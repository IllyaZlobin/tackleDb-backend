import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { ConfigModule } from '@/shared/config/config.module';
import { HealthController } from '@/health/health.controller';

@Module({
  imports: [LoggerModule.forRoot({ pinoHttp: { autoLogging: false } }), ConfigModule],
  controllers: [HealthController]
})
export class MainModule {}
