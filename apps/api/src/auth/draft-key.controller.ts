import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { readSecret } from '../common/crypto/secret-source';
import type { ScopeContext } from '../common/scope/scope.types';
import { CurrentUser } from './current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Per-user key for the web app's local drafts. The browser keeps it in memory only, so
 * the drafts left in storage cannot be read once the user has signed out.
 */
@ApiTags('auth')
@Controller('v1/auth')
export class DraftKeyController {
  @Get('draft-key')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Key that encrypts this user\'s web drafts' })
  draftKey(@CurrentUser() user: ScopeContext): { key: string } {
    const master =
      readSecret('BLIND_INDEX_KEY') ??
      readSecret('JWT_SIGNING_KEY') ??
      readSecret('JWT_ACCESS_SECRET') ??
      (process.env.NODE_ENV === 'production' ? undefined : 'grs-dev-only-draft-key');
    if (!master) throw new Error('No server secret is configured for draft keys');
    const key = crypto.createHmac('sha256', master).update(`web-draft:${user.userId}`).digest('base64');
    return { key };
  }
}
