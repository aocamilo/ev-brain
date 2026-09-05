import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { json } from "express";
import { AppModule } from "./app.module";
import { mountAuthHandler } from "./infrastructure/auth/mount-auth-handler";

async function bootstrap() {
  // bodyParser:false es obligatorio: Better Auth necesita el body crudo, y
  // con el parser JSON de Nest ya montado el cliente de auth se cuelga en
  // "pending" (caveat documentado de better-auth). Se agrega json() a mano
  // más abajo, DESPUÉS de montar el handler de auth.
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  await mountAuthHandler(app);

  const express = app.getHttpAdapter().getInstance();
  express.use(json());

  const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";
  app.enableCors({ origin: [webOrigin], credentials: true });

  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`api listening on :${port}`);
}

bootstrap();
