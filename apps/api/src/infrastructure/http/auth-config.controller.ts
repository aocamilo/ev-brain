import { Controller, Get } from "@nestjs/common";
import { loadAuthConfig } from "../auth/auth-config";

@Controller("auth-config")
export class AuthConfigController {
  @Get()
  get() {
    const cfg = loadAuthConfig();
    return {
      googleEnabled: Boolean(cfg.googleClientId && cfg.googleClientSecret),
      emailOtpEnabled: cfg.emailOtpEnabled,
    };
  }
}
