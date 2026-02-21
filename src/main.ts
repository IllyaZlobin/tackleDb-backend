import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { IConfig } from '@/shared/config/types';
import { MainModule } from '@/main.module';

import { Logger } from 'nestjs-pino';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(MainModule);

  app.useLogger(app.get(Logger));
  const logger = app.get(Logger);

  const configService = app.get(ConfigService<IConfig, true>);

  const appConfig = configService.get('app', { infer: true });

  app.setGlobalPrefix(appConfig.globalPrefix);
  app.enableCors();
  app.enableShutdownHooks();

  await app.listen(appConfig.port);

  logger.log(`==========================================================`);
  logger.log(`Application is running on port ${appConfig.port}. Environment: ${appConfig.env}`);
  logger.log(`==========================================================`);
}
bootstrap();
