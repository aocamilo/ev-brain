export interface UserRecord {
  id: string;
  siteId: string;
  email: string;
  name: string;
  role: string;
  balanceCents: number;
}

export interface UserRepository {
  findById(userId: string): Promise<UserRecord | null>;
  findAllBySite(siteId: string): Promise<UserRecord[]>;
}
