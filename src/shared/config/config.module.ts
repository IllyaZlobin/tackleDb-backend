import { Module } from '@nestjs/common';
import {
  ConfigModule as NestConfigModule,
  ConfigService,
} from '@nestjs/config';
import Joi from 'joi';

import { app, appConfigSchema } from '@/shared/config/app.config';
import {
  database,
  databaseConfigSchema,
} from '@/shared/config/database.config';
import { redis, redisConfigSchema } from '@/shared/config/redis.config';

@Module({
  imports: [
    NestConfigModule.forRoot({
      envFilePath: [`${process.cwd()}/.env`],
      load: [app, database, redis],
      cache: true,
      isGlobal: true,
      expandVariables: true,
      validationSchema: Joi.object({
        ...appConfigSchema,
        ...databaseConfigSchema,
        ...redisConfigSchema,
      }),
      validationOptions: {
        abortEarly: true,
        debug: true,
        stack: true,
      },
    }),
  ],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
