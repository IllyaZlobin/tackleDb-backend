import Joi from 'joi';
import { registerAs } from '@nestjs/config';

export interface RedisConfig {
  url: string;
}

export const redisConfigSchema = {
  REDIS_URL: Joi.string().required()
};

export const redis = registerAs(
  'redis',
  (): Record<string, unknown> => ({
    url: process.env.REDIS_URL
  })
);
