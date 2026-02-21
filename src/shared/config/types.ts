import { ConfigType } from '@nestjs/config';

import { AppConfig } from '@/shared/config/app.config';
import { DatabaseConfig } from '@/shared/config/database.config';
import { RedisConfig } from '@/shared/config/redis.config';

export interface IConfig {
  app: ConfigType<(...args: unknown[]) => AppConfig>;
  database: ConfigType<(...args: unknown[]) => DatabaseConfig>;
  redis: ConfigType<(...args: unknown[]) => RedisConfig>;
}
