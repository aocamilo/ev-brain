import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { InitiateTopUpUseCase } from "../../application/use-cases/initiate-top-up.use-case";
import { ConfirmTopUpUseCase } from "../../application/use-cases/confirm-top-up.use-case";
import { VerifyTopUpUseCase } from "../../application/use-cases/verify-top-up.use-case";
import { SessionGuard } from "./auth/session.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";
import { TopUpDto } from "./dto/top-up.dto";
import { VerifyTopUpDto } from "./dto/verify-top-up.dto";

@Controller()
export class WalletController {
  constructor(
    private readonly initiateTopUp: InitiateTopUpUseCase,
    private readonly confirmTopUp: ConfirmTopUpUseCase,
    private readonly verifyTopUp: VerifyTopUpUseCase,
  ) {}

  @Post("me/wallet/topup")
  @UseGuards(SessionGuard)
  @HttpCode(201)
  async topUp(@CurrentUser() user: AuthenticatedUser, @Body() body: TopUpDto) {
    const result = await this.initiateTopUp.execute({ userId: user.id, amountCents: body.amountCents });
    if (!result.ok) throw new BadRequestException(result.reason);
    return result.checkout;
  }

  // Conciliación iniciada por la PWA al volver del checkout: el id viene
  // del cliente, pero el estado y el monto se le preguntan a Wompi desde
  // acá -- el cliente no puede acreditarse saldo con un id inventado.
  @Post("me/wallet/topup/verify")
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async verify(@CurrentUser() user: AuthenticatedUser, @Body() body: VerifyTopUpDto) {
    const result = await this.verifyTopUp.execute({ userId: user.id, transactionId: body.transactionId });
    if (!result.ok) throw new NotFoundException(result.reason);
    return { status: result.status };
  }

  // Sin SessionGuard: Wompi no manda cookie de sesión. La autenticidad la
  // da el checksum verificado dentro de ConfirmTopUpUseCase, no un guard.
  @Post("payments/webhooks/wompi")
  @HttpCode(200)
  async wompiWebhook(@Req() req: Request) {
    // req.body es el Buffer crudo -- ver el middleware específico de esta
    // ruta en main.ts, montado ANTES del json() global.
    const rawBody = (req.body as Buffer).toString("utf-8");
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v)]));

    const result = await this.confirmTopUp.execute({ rawBody, headers });
    if (!result.ok) throw new UnauthorizedException(result.reason);
    return { received: true };
  }
}
