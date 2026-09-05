import { IsNumber, IsPositive } from "class-validator";

export class UpdateSiteConfigDto {
  @IsNumber()
  @IsPositive()
  maxSiteCurrentMa!: number;

  @IsNumber()
  safetyFactor!: number;

  @IsNumber()
  @IsPositive()
  staticFallbackCurrentMa!: number;

  @IsNumber()
  @IsPositive()
  pricePerKwhCents!: number;
}
