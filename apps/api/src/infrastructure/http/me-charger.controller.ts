import { Controller, Get, HttpCode, Inject, NotFoundException, Post, Query, UseGuards } from "@nestjs/common";
import { AuthorizeChargeUseCase } from "../../application/use-cases/authorize-charge.use-case";
import { StopChargeUseCase } from "../../application/use-cases/stop-charge.use-case";
import { GetResidentSummaryUseCase } from "../../application/use-cases/get-resident-summary.use-case";
import { ListResidentSessionsUseCase } from "../../application/use-cases/list-resident-sessions.use-case";
import { USER_REPOSITORY } from "../../application/tokens";
import { UserRepository } from "../../application/ports/user.repository";
import { SessionGuard } from "./auth/session.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";

const DEFAULT_SESSIONS_LIMIT = 20;
const MAX_SESSIONS_LIMIT = 100;

@Controller("me")
@UseGuards(SessionGuard)
export class MeChargerController {
  constructor(
    private readonly authorizeCharge: AuthorizeChargeUseCase,
    private readonly stopCharge: StopChargeUseCase,
    private readonly getResidentSummary: GetResidentSummaryUseCase,
    private readonly listResidentSessions: ListResidentSessionsUseCase,
    @Inject(USER_REPOSITORY) private readonly userRepo: UserRepository,
  ) {}

  @Post("charger/start")
  @HttpCode(202)
  async start(@CurrentUser() user: AuthenticatedUser) {
    return this.authorizeCharge.execute({ source: "rest", userId: user.id });
  }

  @Post("charger/stop")
  @HttpCode(202)
  async stop(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.stopCharge.executeForUser(user.id, "user_requested");
    if (!result.ok) {
      throw new NotFoundException(result.reason);
    }
    return result;
  }

  @Get("balance")
  async balance(@CurrentUser() user: AuthenticatedUser) {
    const record = await this.userRepo.findById(user.id);
    if (!record) {
      throw new NotFoundException("usuario no encontrado");
    }
    return { balanceCents: record.balanceCents };
  }

  @Get("summary")
  async summary(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.getResidentSummary.execute(user.id);
    if (!result) {
      throw new NotFoundException("usuario no encontrado");
    }
    return result;
  }

  @Get("sessions")
  async sessions(@CurrentUser() user: AuthenticatedUser, @Query("limit") limitParam?: string, @Query("offset") offsetParam?: string) {
    const limit = clamp(Number.parseInt(limitParam ?? "", 10), 1, MAX_SESSIONS_LIMIT, DEFAULT_SESSIONS_LIMIT);
    const offset = clamp(Number.parseInt(offsetParam ?? "", 10), 0, Number.MAX_SAFE_INTEGER, 0);
    return this.listResidentSessions.execute(user.id, limit, offset);
  }
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}
