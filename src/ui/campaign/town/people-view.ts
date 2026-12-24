import * as THREE from "three";
import { type FaceLook, FACES, MODELS, type PersonId, type PersonModel } from "./people";
import { BODY_FRAGMENT, CONTOUR_FRAGMENT, FACE_FRAGMENT, PERSON_VERTEX } from "./people-shaders";
import { createRig, type Place, pose, type PoseInput } from "./pose";
import { BONES } from "./skeleton";
import { freeOnceUploaded, type TownView } from "./view";

export interface Expression {
  blink: number;
  mouth: number;
  browLift: number;
  gaze: { x: number; y: number };
  /** 0 troubled or neutral, 1 rested and smiling. */
  ease: number;
}

export interface PersonFigure {
  show(place: Place, input: PoseInput, face: Expression, drag: { x: number; z: number }): void;
  /** Takes the figure out of the picture, for when the camera is backed into it. */
  setVisible(visible: boolean): void;
  /** Takes them out of the picture together with their shadow, until they are shown again. */
  withdraw(): void;
  /** Where the thing in this hand is gripped, 1 for the left; in the town's own metres, as last shown. */
  grip(side: 1 | -1): [number, number, number];
  dispose(): void;
}

const FEATURES: Record<FaceLook["like"], number> = { banisher: 0, mariam: 1, kamal: 2 };
/** Reaches from the soles to a load on the head; whoever is out of the picture is not drawn. */
const REACH = 1.45;
/** Contour width as a share of the distance, about two pixels at full size. */
const CONTOUR = 0.0021;

export async function addPerson(view: TownView, who: PersonId, shadow: number): Promise<PersonFigure> {
  const model = await MODELS[who]();
  const geometry = geometryOf(model);
  freeOnceUploaded(geometry);
  const look = FACES[who];
  const { rig, uniforms, paint, line } = wardrobe(view, who);
  // The bones put every point where it belongs in the town, so only this sphere follows the person about.
  const around = (geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), REACH));
  const meshes = [paint, line].map((material) => {
    const mesh = new THREE.Mesh(geometry, material);
    view.scene.add(mesh);
    return mesh;
  });
  return {
    show(place, input, face, drag) {
      pose(rig, place, input);
      around.center.set(place.x, place.y + 1, place.z);
      uniforms.uBlink!.value = face.blink;
      uniforms.uMouth!.value = face.mouth;
      uniforms.uBrowLift!.value = face.browLift + face.ease * 0.6;
      (uniforms.uGaze!.value as THREE.Vector2).set(face.gaze.x, face.gaze.y);
      (uniforms.uFace!.value as THREE.Vector4).set(
        look.stubbleAmount, look.browTilt * (1 - face.ease * 0.85), look.smile + face.ease * 0.0085, look.tired * (1 - face.ease * 0.9),
      );
      (uniforms.uDrag!.value as THREE.Vector3).set(drag.x, 0, drag.z);
      uniforms.uScale!.value = place.scale;
      uniforms.uLap!.value = input.rest === "lap" ? 1 : 0;
      view.feet[shadow]!.set(place.x, place.z, 0.42, place.y);
    },
    setVisible(visible) {
      for (const mesh of meshes) mesh.visible = visible;
    },
    withdraw() {
      for (const mesh of meshes) mesh.visible = false;
      view.feet[shadow]!.z = 0;
    },
    grip(side) {
      const at = BONES.indexOf(side > 0 ? "heldL" : "heldR") * 16 + 12;
      return [rig.bones[at]!, rig.bones[at + 1]!, rig.bones[at + 2]!];
    },
    dispose() {
      for (const mesh of meshes) view.scene.remove(mesh);
      for (const material of [...paint, line]) material.dispose();
      geometry.dispose();
    },
  };
}

/**
 * A speck with a person's shaders, so the graphics card can ready them while
 * the people are still being unpacked. Keep it until they are in the scene.
 */
export function standIn(view: TownView): { meshes: THREE.Mesh[]; dispose(): void } {
  const none = (): Int8Array => new Int8Array(24);
  const geometry = geometryOf({
    corners: 6, position: new Float32Array(18), normal: none(), soft: none(), color: new Uint8Array(24), wrap: new Float32Array(12),
    joint: new Uint8Array(24), weight: new Uint8Array(24), face: 3,
  });
  const { paint, line } = wardrobe(view, "banisher");
  const materials = [...paint, line];
  return {
    meshes: materials.map((material) => new THREE.Mesh(geometry, material)),
    dispose() {
      geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

/** Everything about a person except the shape: bones, colours and paint. */
function wardrobe(view: TownView, who: PersonId) {
  const rig = createRig();
  const look = FACES[who];
  const tone = (c: readonly [number, number, number]): THREE.IUniform => ({ value: new THREE.Vector3(...c) });
  const uniforms: Record<string, THREE.IUniform> = {
    ...view.shared,
    uBones: { value: rig.bones }, uLegs: { value: rig.legs }, uDrag: { value: new THREE.Vector3() }, uScale: { value: 1 }, uLap: { value: 0 }, uContour: { value: 0 },
    uWho: { value: FEATURES[look.like] }, uAge: { value: look.age }, uWide: { value: look.wide ?? 0 }, uBrows: { value: look.brows ?? 1 }, uBlink: { value: 0 }, uMouth: { value: 0 }, uBrowLift: { value: 0 }, uGaze: { value: new THREE.Vector2() },
    uSkin: tone(look.skin), uBlush: tone(look.blush), uShadow: tone(look.shadow), uIris: tone(look.iris), uLine: tone(look.line),
    uBrow: tone(look.brow), uLip: tone(look.lip), uStubble: tone(look.stubble),
    uFace: { value: new THREE.Vector4(look.stubbleAmount, look.browTilt, look.smile, look.tired) },
  };
  const base = { glslVersion: THREE.GLSL3, vertexShader: PERSON_VERTEX, blending: THREE.NoBlending } as const;
  const paint = [FACE_FRAGMENT, BODY_FRAGMENT].map((fragmentShader) =>
    new THREE.RawShaderMaterial({ ...base, fragmentShader, uniforms, side: THREE.FrontSide }));
  const line = new THREE.RawShaderMaterial({
    ...base, fragmentShader: CONTOUR_FRAGMENT, uniforms: { ...uniforms, uContour: { value: CONTOUR } }, side: THREE.BackSide,
  });
  return { rig, uniforms, paint, line };
}

export function geometryOf(model: PersonModel): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(model.position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(model.normal, 4, true));
  geometry.setAttribute("soft", new THREE.BufferAttribute(model.soft, 4, true));
  geometry.setAttribute("color", new THREE.BufferAttribute(model.color, 4, true));
  geometry.setAttribute("wrap", new THREE.BufferAttribute(model.wrap, 2));
  geometry.setAttribute("joint", new THREE.BufferAttribute(model.joint, 4));
  geometry.setAttribute("weight", new THREE.BufferAttribute(model.weight, 4, true));
  geometry.addGroup(0, model.face, 0);
  geometry.addGroup(model.face, model.corners - model.face, 1);
  return geometry;
}
