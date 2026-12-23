import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const info = document.getElementById("info");
const bar = document.getElementById("clips");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20242a);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(
  new RoomEnvironment(),
).texture;
const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
);
const controls = new OrbitControls(camera, renderer.domElement);
const timer = new THREE.Timer();
let mixer = null;

function frame(model) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const centre = box.getCenter(new THREE.Vector3());
  camera.near = size / 100;
  camera.far = size * 100;
  camera.position.copy(centre).add(new THREE.Vector3(size, size * 0.6, size));
  camera.updateProjectionMatrix();
  controls.target.copy(centre);
  controls.update();
}

function play(model, clips) {
  mixer = new THREE.AnimationMixer(model);
  for (const clip of clips) {
    const button = document.createElement("button");
    button.textContent = clip.name;
    button.addEventListener("click", () => {
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().play();
    });
    bar.appendChild(button);
  }
}

function describe(names) {
  const { render, memory } = renderer.info;
  const facts = {
    triangles: render.triangles,
    drawCalls: render.calls,
    geometries: memory.geometries,
    textures: memory.textures,
    nodes: names,
  };
  window.assetInfo = facts;
  info.textContent = JSON.stringify(facts, null, 1);
}

const loader = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setDRACOLoader(
    new DRACOLoader().setDecoderPath("three/examples/jsm/libs/draco/gltf/"),
  )
  .setKTX2Loader(
    new KTX2Loader()
      .setTranscoderPath("three/examples/jsm/libs/basis/")
      .detectSupport(renderer),
  );

loader.load(
  "asset.glb",
  (gltf) => {
    scene.add(gltf.scene);
    frame(gltf.scene);
    play(gltf.scene, gltf.animations);
    const names = [];
    gltf.scene.traverse((node) => node.name && names.push(node.name));
    renderer.render(scene, camera);
    describe(names);
    renderer.setAnimationLoop(() => {
      timer.update();
      mixer?.update(timer.getDelta());
      renderer.render(scene, camera);
    });
  },
  undefined,
  (error) => {
    info.textContent = `Load failed: ${error.message}`;
    console.error(error);
  },
);
