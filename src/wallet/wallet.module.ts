import { Module } from '@nestjs/common';
import { CustomerWalletController, MyWalletController } from './wallet.controller.js';
import { WalletService } from './wallet.service.js';

@Module({ controllers: [MyWalletController, CustomerWalletController], providers: [WalletService] })
export class WalletModule {}
