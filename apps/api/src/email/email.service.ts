import { isTraining } from '../common/env/app-env';
import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';
import { waitUntil } from '@vercel/functions';

export interface SendCodeResult {
  message: string;
  expiresAt: Date;
  cooldownSeconds: number;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private static readonly CODE_TTL_MINUTES = 15;
  private static readonly MAX_ATTEMPTS = 5;
  private static readonly COOLDOWN_SECONDS = 60;
  /** Wrong reset-code guesses allowed per account in 24 hours, across all codes and IPs. */
  private static readonly MAX_DAILY_RESET_ATTEMPTS = 20;

  private liveTransporter: nodemailer.Transporter;
  private readonly silentTransporter = nodemailer.createTransport({ jsonTransport: true });

  /** Training mode never sends mail. */
  private get transporter(): nodemailer.Transporter {
    return isTraining() ? this.silentTransporter : this.liveTransporter;
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.initTransporter();
  }

  /**
   * Initializes the nodemailer transport from SMTP credentials, URL, or fallback.
   */
  private initTransporter(): void {
    const smtpUrl = this.configService.get<string>('SMTP_URL');
    const host = this.configService.get<string>('SMTP_HOST');

    if (smtpUrl) {
      this.liveTransporter = nodemailer.createTransport(smtpUrl);
    } else if (host) {
      const port = parseInt(
        this.configService.get<string>('SMTP_PORT', '587'),
        10,
      );
      const secure =
        this.configService.get<string>('SMTP_SECURE') === 'true' ||
        port === 465;
      const user = this.configService.get<string>('SMTP_USER');
      const pass = this.configService.get<string>('SMTP_PASS');

      this.liveTransporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user && pass ? { user, pass } : undefined,
      });
    } else {
      // Local development fallback: json transport to prevent network attempts
      this.liveTransporter = nodemailer.createTransport({
        jsonTransport: true,
      });
    }
  }

  /**
   * Sends a plain security notice (new device, lockout, MFA change). Best effort:
   * a delivery failure is logged and never blocks the caller.
   */
  async sendSecurityNotice(to: string, subject: string, text: string): Promise<void> {
    const from =
      this.configService.get<string>('SMTP_FROM') ||
      this.configService.get<string>('SMTP_USER') ||
      'no-reply@grs.local';
    const promise = this.transporter
      .sendMail({ from, to, subject, text })
      .then(() => undefined)
      .catch((err: Error) => {
        this.logger.warn(`Security notice not delivered: ${err.message}`);
      });
    try {
      waitUntil(promise);
    } catch (_) {
      // not running on Vercel
    }
    await promise;
  }

  /**
   * Generates a cryptographically secure 6-digit verification code.
   * Stores SHA-256 hash in database with 15-minute expiration (M1.15).
   * Enforces 60-second resend cooldown.
   */
  async sendCode(
    profileId: string,
    email: string,
    purpose: 'verify' | 'reset',
  ): Promise<SendCodeResult> {
    const cleanEmail = email.trim().toLowerCase();
    const now = new Date();

    // Check cooldown from last code sent
    const recentCode = await this.prisma.emailCode.findFirst({
      where: {
        profileId,
        purpose,
        createdAt: {
          gt: new Date(now.getTime() - EmailService.COOLDOWN_SECONDS * 1000),
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentCode) {
      const remainingSeconds = Math.ceil(
        (EmailService.COOLDOWN_SECONDS * 1000 -
          (now.getTime() - recentCode.createdAt.getTime())) /
        1000,
      );
      throw new BadRequestException({
        code: 'EMAIL_COOLDOWN',
        message_key: 'errors.auth.email_cooldown',
        message: `Please wait ${remainingSeconds} seconds before requesting a new code`,
        cooldownSeconds: remainingSeconds,
      });
    }

    // Generate 6-digit code
    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = this.hashCode(rawCode);
    const expiresAt = new Date(
      now.getTime() + EmailService.CODE_TTL_MINUTES * 60 * 1000,
    );

    await this.prisma.emailCode.create({
      data: {
        profileId,
        email: cleanEmail,
        purpose,
        codeHash,
        expiresAt,
        attempts: 0,
      },
    });

    const stored = this.dispatchEmail(cleanEmail, rawCode, purpose).catch(async (err) => {
      this.logger.warn(`Failed to dispatch email to profile ${profileId}: ${err.message}`);
      // An undelivered code must not start the resend cooldown.
      await this.prisma.emailCode.deleteMany({ where: { profileId, purpose, codeHash } });
      throw err;
    });

    if (purpose === 'verify') {
      // The signed-in user is waiting: only say "sent" once it has been.
      await stored;
    } else {
      // Password reset answers the same way whether or not the account exists
      // (Invariant 14), so it neither waits for nor reports the delivery.
      const background = stored.catch(() => undefined);
      try {
        waitUntil(background);
      } catch (_) {
        // In non-Vercel runtimes (e.g. tests or local standard Node), waitUntil is safe to ignore
      }
    }

    return {
      message: 'Verification code sent',
      expiresAt,
      cooldownSeconds: EmailService.COOLDOWN_SECONDS,
    };
  }

  /**
   * Verifies candidate 6-digit code.
   * Invalidates after 5 failed attempts or 15 minutes.
   * With keepCode, a correct code stays usable (and costs no attempt) until consumeCode.
   */
  async verifyCode(
    profileId: string,
    email: string,
    candidateCode: string,
    purpose: 'verify' | 'reset',
    options?: { keepCode?: boolean },
  ): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = candidateCode.trim();
    const now = new Date();

    const record = await this.prisma.emailCode.findFirst({
      where: {
        profileId,
        email: cleanEmail,
        purpose,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new UnauthorizedException({
        code: 'CODE_EXPIRED_OR_NOT_FOUND',
        message_key: 'errors.auth.code_expired',
        message: 'Verification code has expired or was not requested',
      });
    }

    // A new code brings 5 new tries, so reset codes also share a daily budget.
    if (purpose === 'reset') {
      const used = await this.prisma.emailCode.aggregate({
        where: { profileId, purpose, createdAt: { gt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
        _sum: { attempts: true },
      });
      if ((used._sum.attempts ?? 0) >= EmailService.MAX_DAILY_RESET_ATTEMPTS) {
        throw new UnauthorizedException({
          code: 'TOO_MANY_ATTEMPTS',
          message_key: 'errors.auth.too_many_attempts',
          message: 'Too many incorrect attempts today. Try again tomorrow or ask your administrator.',
        });
      }
    }

    // Atomically increment attempts conditionally if under MAX_ATTEMPTS to prevent concurrency race
    const updateResult = await this.prisma.emailCode.updateMany({
      where: {
        id: record.id,
        attempts: { lt: EmailService.MAX_ATTEMPTS },
      },
      data: {
        attempts: { increment: 1 },
      },
    });

    if (updateResult.count === 0) {
      throw new UnauthorizedException({
        code: 'TOO_MANY_ATTEMPTS',
        message_key: 'errors.auth.too_many_attempts',
        message: 'Too many incorrect attempts. Please request a new code.',
      });
    }

    const candidateHash = this.hashCode(cleanCode);
    const isMatch = candidateHash === record.codeHash;

    if (!isMatch) {
      const refreshed = await this.prisma.emailCode.findUnique({
        where: { id: record.id },
      });
      const attemptsDone = refreshed?.attempts ?? record.attempts + 1;
      throw new UnauthorizedException({
        code: 'INVALID_CODE',
        message_key: 'errors.auth.invalid_code',
        message: 'Incorrect verification code',
        remainingAttempts: Math.max(
          0,
          EmailService.MAX_ATTEMPTS - attemptsDone,
        ),
      });
    }

    if (options?.keepCode) {
      // Only wrong guesses count toward the limit.
      await this.prisma.emailCode.updateMany({
        where: { id: record.id },
        data: { attempts: { decrement: 1 } },
      });
      return true;
    }

    // Code verified: delete used codes for this profile & purpose
    await this.consumeCode(profileId, purpose);

    return true;
  }

  /** Deletes a user's codes. False if another request already used them. */
  async consumeCode(
    profileId: string,
    purpose: 'verify' | 'reset',
  ): Promise<boolean> {
    const { count } = await this.prisma.emailCode.deleteMany({
      where: { profileId, purpose },
    });
    return count > 0;
  }

  private hashCode(code: string): string {
    return crypto.createHash('sha256').update(code).digest('hex');
  }

  /**
   * Sends email using configured nodemailer transporter.
   * Never logs plaintext code or recipient PII (Invariant 6).
   */
  private async dispatchEmail(
    email: string,
    code: string,
    purpose: 'verify' | 'reset',
  ): Promise<void> {
    const from =
      this.configService.get<string>('SMTP_FROM') ||
      this.configService.get<string>('EMAIL_FROM') ||
      'GRS Platform <no-reply@grs.gov.lk>';

    const subject =
      purpose === 'verify'
        ? 'GRS Platform — Email Verification Code'
        : 'GRS Platform — Password Reset Code';

    const text = `Your GRS verification code is: ${code}\nThis code will expire in 15 minutes.\nDo not share this code with anyone.`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #CFD8DC; border-radius: 8px; background-color: #FFFFFF;">
        <h2 style="color: #004D40; margin-top: 0; font-size: 20px;">Global Research & Survey (GRS)</h2>
        <p style="color: #1C1B1F; font-size: 15px;">Your verification code is:</p>
        <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #004D40; background-color: #E0F2F1; padding: 18px; text-align: center; border-radius: 8px; margin: 24px 0;">
          ${code}
        </div>
        <p style="color: #49454F; font-size: 13px; line-height: 1.5;">This code will expire in 15 minutes. If you did not request this verification, please contact your administrative coordinator immediately.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from,
        to: email,
        subject,
        text,
        html,
      });

      // Mask email for PII safety (Invariant 6)
      const maskedEmail = email.replace(/(^.).*(@.*$)/, '$1***$2');
      this.logger.log(
        `[EmailService] Dispatched ${purpose} code to ${maskedEmail} via nodemailer (Expires in 15m)`,
      );
    } catch (err: any) {
      this.logger.error(
        `[EmailService] Nodemailer dispatch failed: ${err.message}`,
      );
      if (this.configService.get<string>('NODE_ENV') === 'production') {
        throw new BadRequestException(
          'Failed to deliver verification code. Please try again.',
        );
      }
    }
  }
}
