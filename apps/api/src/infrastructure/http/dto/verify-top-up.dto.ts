import { IsString, Matches } from "class-validator";

export class VerifyTopUpDto {
  // Los ids de Wompi son del estilo "1234-1700000000-12345" -- el patrón
  // evita que el valor altere la URL con la que consultamos a Wompi.
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  transactionId!: string;
}
