import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { isTraining } from './app-env';
import { ENVIRONMENT_KEY } from './training-database';

/** Refuses to start when APP_ENV and the database disagree. */
@Injectable()
export class EnvironmentCheckService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) { }

  async onModuleInit(): Promise<void> {
    const training = isTraining();
    let marked = false;
    try {
      const row = await this.prisma.appSetting.findUnique({
        where: { key: ENVIRONMENT_KEY },
      });
      marked = row?.value === 'training';
    } catch (err) {
      // Training fails closed. Production keeps its old behaviour when the database is briefly unreachable.
      if (training) throw err;
      return;
    }
    if (training && !marked) {
      throw new Error(
        'APP_ENV=training but this database is not marked as a training database. ' +
        'Refusing to start: it may be production. See docs/runbooks/training-mode.md.',
      );
    }
    if (!training && marked) {
      throw new Error(
        'This is a training database but APP_ENV is not "training". Refusing to start.',
      );
    }
  }
}
