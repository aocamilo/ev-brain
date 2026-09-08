import { IsIn, IsInt, IsOptional, IsPositive, IsUUID } from "class-validator";

export class UpdateChargerDto {
  @IsOptional()
  @IsIn(["enabled", "disabled"])
  status?: string;

  @IsOptional()
  @IsInt()
  @IsPositive()
  maxCurrentMa?: number;

  @IsOptional()
  @IsUUID()
  userId?: string;
}
