import { Injectable } from "@nestjs/common";
import { UserRecord, UserRepository } from "../../../application/ports/user.repository";
import { PrismaService } from "../prisma.service";

@Injectable()
export class UserPrismaRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(userId: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { id: userId } });
  }
}
