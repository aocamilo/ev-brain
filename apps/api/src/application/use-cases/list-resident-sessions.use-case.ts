import { ChargingSessionRepository, ClosedSessionRecord } from "../ports/charging-session.repository";

export class ListResidentSessionsUseCase {
  constructor(private readonly sessionRepo: ChargingSessionRepository) {}

  async execute(userId: string, limit: number, offset: number): Promise<{ items: ClosedSessionRecord[]; total: number }> {
    return this.sessionRepo.listByUser(userId, limit, offset);
  }
}
