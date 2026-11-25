import { Module } from '@nestjs/common';
import { MyReviewsController, PublicReviewsController, ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

/** W2-F2: service reviews (customer submit/edit, admin moderation, public published list). */
@Module({
  controllers: [MyReviewsController, ReviewsController, PublicReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
