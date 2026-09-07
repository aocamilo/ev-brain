import { IsInt, Max, Min } from "class-validator";

export class TopUpDto {
  @IsInt()
  @Min(500_000)
  @Max(500_000_000)
  amountCents!: number;
}
