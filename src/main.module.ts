import { Module } from '@nestjs/common';
import { ConfigModule } from '@/shared/config/config.module';
import { HealthController } from '@/health/health.controller';
import { LoggerModule } from 'nestjs-pino';

@Module({
  imports: [
    LoggerModule.forRoot({ pinoHttp: { autoLogging: false } }),
    ConfigModule,
  ],
  controllers: [HealthController],
})
export class MainModule {}
