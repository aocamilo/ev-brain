import { IsInt, IsOptional, IsPositive, IsUUID } from "class-validator";

export class CreateChargerDto {
  @IsInt()
  @IsPositive()
  chargerId!: number;

  @IsInt()
  @IsPositive()
  maxCurrentMa!: number;

  @IsOptional()
  @IsUUID()
  userId?: string;
}
