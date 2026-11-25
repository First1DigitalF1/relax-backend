import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators.js';
import { AutomaticDiscountsService } from './automatic-discounts.service.js';
import type { PublicOfferDto } from './dto/automatic-discount.dto.js';

/**
 * F4: public read of the automatic offers valid today (for the website). Read-only, display fields only; the admin
 * routes stay on /automatic-discounts (ADMIN). Prices are still decided by the server when quoting/booking.
 */
@ApiTags('offers')
@Controller('offers')
export class OffersController {
  constructor(private readonly discounts: AutomaticDiscountsService) {}

  @Public()
  @Get()
  @ApiOkResponse({ description: 'Active offers valid today (Riyadh), oldest first, at most 20: nameAr, kind, value, minEligibleAmount, maxDiscountAmount, endDate' })
  list(): Promise<PublicOfferDto[]> {
    return this.discounts.listCurrent();
  }
}
