"use client";

import { CameraControls } from "@react-three/drei";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Box3, Vector3 } from "three";
import type { RoomBox } from "./Room";

// SALÃO 3D — câmera. Abre em visão ISOMÉTRICA (45° de lado, ~35° de altura) enquadrando o salão inteiro e tudo se move com
// transição suave (camera-controls): girar, aproximar, arrastar o salão e ir até a mesa tocada. Limites: não passa por baixo
// do piso, não aproxima demais nem foge do salão (o ponto que a câmera olha fica dentro das paredes).
// Mouse: botão esquerdo gira, direito arrasta, roda aproxima (na direção do ponteiro). Toque: 1 dedo gira, 2 dedos aproximam e arrastam.

export const ISO_AZIMUTH = Math.PI / 4;
export const ISO_POLAR = (55 * Math.PI) / 180; // a partir da vertical: 35° de altura, como um jogo isométrico
const MIN_POLAR = (12 * Math.PI) / 180;
const MAX_POLAR = (78 * Math.PI) / 180; // nunca rente ao chão
const FOCUS_DISTANCE = 9; // distância confortável para ver uma mesa com as cadeiras
const MARGIN = 1.5; // o alvo pode passar um pouco das paredes (ver a borda do salão)

export type CameraApi = {
  /** Volta à visão isométrica do salão inteiro. */
  overview: () => void;
  /** Gira o salão em volta do centro da tela (graus; positivo = sentido horário visto de cima). */
  rotate: (degrees: number) => void;
  /** Aproxima (>1) ou afasta (<1). */
  zoom: (factor: number) => void;
  /** Leva o centro da tela até o ponto (mesa selecionada), aproximando se estiver longe. */
  focus: (x: number, z: number) => void;
  /** Ângulo da câmera em volta do salão (radianos; 0 = olhando de +z para -z). As setas do modo organizar seguem a tela. */
  azimuth: () => number;
};

type Props = { box: RoomBox; enabled: boolean; reducedMotion: boolean };

/** Ponto de câmera para olhar `target` de `distance` metros na direção (azimute, polar). */
export function orbitPosition(target: { x: number; z: number }, distance: number, azimuth: number, polar: number) {
  return new Vector3().setFromSphericalCoords(distance, polar, azimuth).add(new Vector3(target.x, 0, target.z));
}

/** Raio de uma esfera que cobre o salão (metade da diagonal do piso). */
export function roomRadius(box: RoomBox) {
  return Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2;
}

export const CameraRig = forwardRef<CameraApi, Props>(function CameraRig({ box, enabled, reducedMotion }, ref) {
  const controls = useRef<CameraControls>(null);
  const animate = !reducedMotion;
  const center = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 };
  const radius = roomRadius(box);

  const overviewDistance = () => (controls.current ? controls.current.getDistanceToFitSphere(radius) * 0.82 : radius * 2.4);
  const lookFrom = (distance: number, target: { x: number; z: number }, azimuth: number, polar: number, transition: boolean) => {
    const pos = orbitPosition(target, distance, azimuth, polar);
    void controls.current?.setLookAt(pos.x, pos.y, pos.z, target.x, 0, target.z, transition);
  };

  useImperativeHandle(ref, () => ({
    overview: () => {
      const c = controls.current;
      if (!c) return;
      // mantém o "lado" mais próximo do isométrico (sem dar volta inteira)
      const turns = Math.round((c.azimuthAngle - ISO_AZIMUTH) / (2 * Math.PI));
      lookFrom(overviewDistance(), center, ISO_AZIMUTH + turns * 2 * Math.PI, ISO_POLAR, animate);
    },
    rotate: (degrees) => void controls.current?.rotate((-degrees * Math.PI) / 180, 0, animate),
    zoom: (factor) => {
      const c = controls.current;
      if (c) void c.dollyTo(c.distance / factor, animate);
    },
    focus: (x, z) => {
      const c = controls.current;
      if (!c) return;
      void c.moveTo(x, 0, z, animate);
      if (c.distance > FOCUS_DISTANCE * 1.4) void c.dollyTo(FOCUS_DISTANCE, animate);
    },
    azimuth: () => controls.current?.azimuthAngle ?? ISO_AZIMUTH,
  }));

  // entrada: a câmera "pousa" no salão vindo de mais alto (sem animação para quem pediu menos movimento)
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    c.normalizeRotations();
    lookFrom(overviewDistance() * 1.45, center, ISO_AZIMUTH - Math.PI / 6, MIN_POLAR + 0.15, false);
    lookFrom(overviewDistance(), center, ISO_AZIMUTH, ISO_POLAR, animate);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // o ponto que a câmera olha não sai do salão (com uma folga para ver as paredes)
  useEffect(() => {
    controls.current?.setBoundary(new Box3(new Vector3(box.x0 - MARGIN, 0, box.z0 - MARGIN), new Vector3(box.x1 + MARGIN, 0, box.z1 + MARGIN)));
  }, [box.x0, box.x1, box.z0, box.z1]);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      enabled={enabled}
      smoothTime={reducedMotion ? 0 : 0.35}
      draggingSmoothTime={reducedMotion ? 0 : 0.1}
      minPolarAngle={MIN_POLAR}
      maxPolarAngle={MAX_POLAR}
      minDistance={3}
      maxDistance={Math.max(24, radius * 4)}
      dollyToCursor
    />
  );
});
