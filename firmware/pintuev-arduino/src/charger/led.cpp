#include "led.h"

#include <Adafruit_NeoPixel.h>

#include "config.h"

namespace led {

namespace {
Adafruit_NeoPixel px(1, cfg::PIN_LED_RGB, NEO_GRB + NEO_KHZ800);
uint32_t lastColor = 0xFFFFFFFF;
}  // namespace

void begin() {
  px.begin();
  px.setBrightness(80);
  px.clear();
  px.show();
}

void show(Pattern p, uint32_t nowMs) {
  const bool blinkOn = (nowMs / 400) % 2 == 0;
  uint32_t c = 0;
  switch (p) {
    case Pattern::FAULT:           c = px.Color(255, 0, 0); break;
    case Pattern::NOT_PROVISIONED: c = blinkOn ? px.Color(255, 0, 255) : 0; break;
    case Pattern::OTA:             c = blinkOn ? px.Color(255, 220, 0) : 0; break;
    case Pattern::WATCHDOG:        c = blinkOn ? px.Color(255, 0, 0) : 0; break;
    case Pattern::CHARGING:        c = px.Color(0, 255, 0); break;
    case Pattern::SESSION_IDLE:    c = blinkOn ? px.Color(0, 255, 0) : 0; break;
    case Pattern::EV_CONNECTED:    c = px.Color(255, 165, 0); break;
    case Pattern::STANDBY_AUTO:    c = px.Color(0, 0, 255); break;
    case Pattern::STANDBY_SLAVE:   c = px.Color(0, 180, 255); break;
  }
  if (c == lastColor) return;  // show() solo cuando cambia
  lastColor = c;
  px.setPixelColor(0, c);
  px.show();
}

}  // namespace led
