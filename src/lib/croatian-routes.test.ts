import assert from "node:assert/strict";
import { test } from "node:test";
import {
  closeTour,
  computeMultiStopRoute,
  computeOptimalRoute,
  isReturnTrip,
} from "./croatian-routes.ts";

const TOUR = ["Zagreb", "Split", "Dubrovnik", "Rijeka"];

test("kružna tura dodaje samo zadnju dionicu do polazišta", () => {
  const open = computeMultiStopRoute(TOUR);
  const closed = computeMultiStopRoute(closeTour(TOUR));
  const back = computeOptimalRoute("Rijeka", "Zagreb");
  assert.equal(open.totalDistanceKm, 1212);
  assert.equal(closed.totalDistanceKm, 1212 + back.distanceKm);
  assert.equal(closed.legs.length, 4);
  assert.equal(closed.maxDistanceFromOriginKm, open.maxDistanceFromOriginKm);
});

test("već zatvorena ruta ne dobiva drugi povratak", () => {
  const closed = closeTour(TOUR);
  assert.deepEqual(closeTour(closed), closed);
});

test("povratak se prepoznaje iz prijeđenih kilometara", () => {
  assert.equal(isReturnTrip(TOUR, 1212), false);
  assert.equal(isReturnTrip(TOUR, 1377), true);
  assert.equal(isReturnTrip(["Split", "Makarska", "Dubrovnik"], 468), true);
  assert.equal(isReturnTrip(TOUR, 0), true);
});
