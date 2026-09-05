import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AppModule } from "../../src/app.module";
import { SESSION_RESOLVER } from "../../src/infrastructure/http/auth/session-resolver.port";
import { HeaderSessionResolver } from "../../src/infrastructure/http/auth/header-session-resolver";

/**
 * Reemplaza el SESSION_RESOLVER real (Better Auth) por HeaderSessionResolver
 * -- así el import() dinámico de better-auth (ESM puro, Jest no lo soporta,
 * ver auth-instance.ts) nunca se dispara en los tests. Los specs siguen
 * autenticando con `x-user-id`, igual que antes con DevUserGuard.
 */
export async function bootstrapTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SESSION_RESOLVER)
    .useClass(HeaderSessionResolver)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.init();
  return app;
}
