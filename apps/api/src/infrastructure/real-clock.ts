import { Injectable } from "@nestjs/common";
import { ClockPort } from "../application/ports/clock.port";

@Injectable()
export class RealClock implements ClockPort {
  now(): Date {
    return new Date();
  }
}
