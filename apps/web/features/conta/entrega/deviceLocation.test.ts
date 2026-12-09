import { describe, expect, it } from "vitest";
import { LOCATION_MESSAGES, accuracyLabel, locateDevice } from "./deviceLocation";

const geo = (outcome: { coords?: { latitude: number; longitude: number; accuracy: number }; code?: number }) => ({
  getCurrentPosition: (ok: PositionCallback, fail: PositionErrorCallback) =>
    outcome.coords ? ok({ coords: outcome.coords } as GeolocationPosition) : fail({ code: outcome.code } as GeolocationPositionError),
}) as unknown as Geolocation;

describe("locateDevice (API de geolocalização do navegador)", () => {
  it("devolve as coordenadas com a precisão arredondada", async () => {
    expect(await locateDevice(geo({ coords: { latitude: -22.9, longitude: -43.1, accuracy: 12.6 } }), true))
      .toEqual({ ok: true, origin: { lat: -22.9, lng: -43.1, accuracyM: 13 } });
  });
  it("explica cada falha em linguagem simples", async () => {
    expect(await locateDevice(geo({ code: 1 }), true)).toEqual({ ok: false, error: LOCATION_MESSAGES.denied });
    expect(await locateDevice(geo({ code: 2 }), true)).toEqual({ ok: false, error: LOCATION_MESSAGES.unavailable });
    expect(await locateDevice(geo({ code: 3 }), true)).toEqual({ ok: false, error: LOCATION_MESSAGES.timeout });
    expect(await locateDevice(undefined, true)).toEqual({ ok: false, error: LOCATION_MESSAGES.unsupported });
    expect(await locateDevice(geo({ code: 1 }), false)).toEqual({ ok: false, error: LOCATION_MESSAGES.unsupported }); // página sem https
  });
  it("precisão em m ou km", () => {
    expect(accuracyLabel(35)).toBe("precisão de 35 m");
    expect(accuracyLabel(2400)).toBe("precisão de 2,4 km");
  });
});
