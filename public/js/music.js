const container = document.getElementById('sphere-container');
const width = Math.max(container.clientWidth, 300);
const height = Math.max(container.clientHeight, 300);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
// Extra breathing room so inward dips and outward peaks stay inside the viewport
camera.position.z = 6.8;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(width, height);
container.appendChild(renderer.domElement);

const sphereGroup = new THREE.Group();
scene.add(sphereGroup);

const centerWrapper = document.createElement('div');
centerWrapper.className = 'sphere-node-wrapper';

const centerImg = document.createElement('img');
centerImg.className = 'center-emoji-img';
centerWrapper.appendChild(centerImg);

const centerLabel = new THREE.CSS2DObject(centerWrapper);
centerLabel.position.set(0, 0, 0);

sphereGroup.add(centerLabel);

const controls = new THREE.TrackballControls(camera, renderer.domElement);
controls.noZoom = true;
controls.noPan = true;
controls.rotateSpeed = 1.2;
controls.dynamicDampingFactor = 0.04;

const labelRenderer = new THREE.CSS2DRenderer();
labelRenderer.setSize(width, height);
labelRenderer.domElement.className = 'css2d-label-renderer';
container.appendChild(labelRenderer.domElement);

// Auto-detect working asset root while keeping '../' as the immediate default
const ASSET_ROOT_CANDIDATES = [
	'../',
	'./',
	'../../',
	'/Absconditum/public/',
	'Absconditum/public/',
	'/public/'
];

let resolvedRoot = '../';
centerImg.src = `${resolvedRoot}gifs/headphonesemoji.gif`;

// 1. Generate 36 items automatically
const totalImages = 36;
const items = [];
for (let i = 1; i <= totalImages; i++) {
	items.push({
		src: `${resolvedRoot}images/image${i}.jpg`,
		url: `https://example.com/page${i}`
	});
}

// 2. Mathematical distribution for 36 points on a sphere (Fibonacci Sphere algorithm)
const r = 2.8;
const phi = (1 + Math.sqrt(5)) / 2;
const eqNodes = [];
const nodeImgs = [];

// Deterministic frequency-band assignment across the 36 covers
const bandTMap = Array.from({ length: totalImages }, (_, idx) => {
	const scrambled = (idx * 7 + 3) % totalImages;
	return scrambled / (totalImages - 1);
});

function createImageNode(imageSrc, x, y, z, url, index) {
	const wrapper = document.createElement('div');
	wrapper.className = 'sphere-node-wrapper';

	const img = document.createElement('img');
	img.src = imageSrc;
	img.className = 'sphere-img';
	img.onclick = (e) => {
		e.stopPropagation();
		window.location.href = url;
	};

	wrapper.appendChild(img);
	nodeImgs.push({ img, index });

	const label = new THREE.CSS2DObject(wrapper);
	label.position.set(x, y, z);
	sphereGroup.add(label);

	const basePos = new THREE.Vector3(x, y, z);
	const baseDir = basePos.clone().normalize();
	const t = bandTMap[index];

	// Logarithmic bin mapping so sub-bass, mids, and treble map consistently
	const minBin = 1;
	const maxBin = 200;
	const binStart = Math.round(minBin * Math.pow(maxBin / minBin, t));
	const binEnd = Math.max(binStart + 1, Math.round(minBin * Math.pow(maxBin / minBin, Math.min(1, t + 0.045))));

	eqNodes.push({
		label,
		baseDir,
		binStart,
		binEnd,
		bandT: t,
		smoothVal: 0
	});
}

items.forEach((item, i) => {
	const theta = 2 * Math.PI * i / phi;
	const y = 1 - (i / (totalImages - 1)) * 2;
	const radiusAtY = Math.sqrt(1 - y * y);

	const x = Math.cos(theta) * radiusAtY * r;
	const z = Math.sin(theta) * radiusAtY * r;
	const scaledY = y * r;

	createImageNode(item.src, x, scaledY, z, item.url, i);
});

function resolveAssetRoots(probeRelPath, onResolved) {
	let idx = 0;
	function tryNext() {
		if (idx >= ASSET_ROOT_CANDIDATES.length) return;
		const root = ASSET_ROOT_CANDIDATES[idx++];
		const probe = new Image();
		probe.onload = () => onResolved(root);
		probe.onerror = tryNext;
		probe.src = `${root}${probeRelPath}`;
	}
	tryNext();
}

// Only rewrite image sources if a different root actually succeeds
resolveAssetRoots('images/image1.jpg', (root) => {
	if (root === resolvedRoot) return;
	resolvedRoot = root;
	centerImg.src = `${resolvedRoot}gifs/headphonesemoji.gif`;
	nodeImgs.forEach(({ img, index }) => {
		img.src = `${resolvedRoot}images/image${index + 1}.jpg`;
	});
});

window.addEventListener('resize', () => {
	const w = Math.max(container.clientWidth, 300);
	const h = Math.max(container.clientHeight, 300);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
	renderer.setSize(w, h);
	labelRenderer.setSize(w, h);
});

// 3. Global/System/Tab Audio EQ (prefers Entire Screen/System audio; optional mic fallback)
let audioCtx = null;
let analyser = null;
let dataArray = null;
let activeStream = null;
let isAudioActive = false;

const eqBtn = document.getElementById('eq-toggle');

function stopEq() {
	if (activeStream) {
		activeStream.getTracks().forEach((track) => track.stop());
		activeStream = null;
	}
	if (audioCtx) {
		audioCtx.close().catch(() => {});
		audioCtx = null;
	}
	analyser = null;
	dataArray = null;
	isAudioActive = false;

	if (eqBtn) {
		eqBtn.textContent = 'VISUALIZER';
		eqBtn.title = 'Pick Entire Screen (system audio) or Spotify/YouTube Tab';
		eqBtn.classList.remove('active');
	}
}

async function toggleEq() {
	if (isAudioActive) {
		stopEq();
		return;
	}

	try {
		let stream = null;
		let sourceLabel = 'EQ ON';

		if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
			try {
				stream = await navigator.mediaDevices.getDisplayMedia({
					video: true,
					audio: {
						echoCancellation: false,
						noiseSuppression: false,
						autoGainControl: false,
						suppressLocalAudioPlayback: false
					},
					systemAudio: 'include',
					windowAudio: 'system'
				});

				if (stream.getAudioTracks().length === 0) {
					stream.getTracks().forEach((t) => t.stop());
					stream = null;
				} else {
					sourceLabel = 'SYS EQ ON';
				}
			} catch (_) {
				stream = null;
			}
		}

		// Fallback to microphone only when display capture is unavailable (e.g., mobile)
		if (!stream && !navigator.mediaDevices?.getDisplayMedia && navigator.mediaDevices?.getUserMedia) {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: false,
					noiseSuppression: false,
					autoGainControl: false
				}
			});
			sourceLabel = 'MIC EQ ON';
		}

		if (!stream) {
			if (eqBtn) {
				eqBtn.textContent = 'NO AUDIO';
				setTimeout(() => {
					if (!isAudioActive && eqBtn) eqBtn.textContent = 'VISUALIZER';
				}, 1800);
			}
			return;
		}

		activeStream = stream;
		const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
		audioCtx = new AudioContextCtor();
		const source = audioCtx.createMediaStreamSource(stream);

		analyser = audioCtx.createAnalyser();
		analyser.fftSize = 512;
		analyser.smoothingTimeConstant = 0.6;
		source.connect(analyser);

		dataArray = new Uint8Array(analyser.frequencyBinCount);
		isAudioActive = true;

		if (eqBtn) {
			eqBtn.textContent = sourceLabel;
			eqBtn.classList.add('active');
		}

		stream.getTracks().forEach((track) => {
			track.onended = () => stopEq();
		});
	} catch (_) {
		stopEq();
	}
}

if (eqBtn) {
	eqBtn.addEventListener('click', toggleEq);
}

// Bidirectional EQ displacement (inward dips + outward spikes) with safe bounds
const eqPushMax = 0.9;
const eqPullMax = 0.65;
const minRadius = 1.65; // keeps covers outside the center emoji
const maxRadius = 3.95; // keeps covers comfortably inside the frame

function computeRadiusFromSmooth(smoothVal) {
	const delta = smoothVal >= 0
		? smoothVal * eqPushMax
		: smoothVal * eqPullMax;
	return Math.max(minRadius, Math.min(maxRadius, r + delta));
}

function animate() {
	requestAnimationFrame(animate);

	if (isAudioActive && analyser && dataArray) {
		analyser.getByteFrequencyData(dataArray);

		for (let i = 0; i < eqNodes.length; i++) {
			const node = eqNodes[i];
			let sum = 0;
			let count = 0;
			const end = Math.min(dataArray.length, node.binEnd);

			for (let b = node.binStart; b < end; b++) {
				sum += dataArray[b];
				count++;
			}

			const avg = count > 0 ? sum / count : 0;
			const trebleBoost = 1 + node.bandT * 0.45;
			const norm = Math.min(1, (avg / 255) * trebleBoost);

			// Center around a baseline so quiet bands dip inward and peaks spike outward
			const centered = (norm - 0.36) / 0.64;
			const clamped = Math.max(-1, Math.min(1, centered));
			const signedTarget = clamped >= 0
				? Math.pow(clamped, 1.4)
				: -Math.pow(-clamped, 1.15);

			const rate = Math.abs(signedTarget) > Math.abs(node.smoothVal) ? 0.42 : 0.14;
			node.smoothVal += (signedTarget - node.smoothVal) * rate;

			node.label.position.copy(node.baseDir).multiplyScalar(computeRadiusFromSmooth(node.smoothVal));
		}
	} else {
		for (let i = 0; i < eqNodes.length; i++) {
			const node = eqNodes[i];
			if (Math.abs(node.smoothVal) > 0.001) {
				node.smoothVal *= 0.9;
				node.label.position.copy(node.baseDir).multiplyScalar(computeRadiusFromSmooth(node.smoothVal));
			} else if (node.smoothVal !== 0) {
				node.smoothVal = 0;
				node.label.position.copy(node.baseDir).multiplyScalar(r);
			}
		}
	}

	sphereGroup.rotation.x += 0.001;
	sphereGroup.rotation.y += 0.002;

	controls.update();
	renderer.render(scene, camera);
	labelRenderer.render(scene, camera);
}

animate();

let lastRainTime = 0;

window.addEventListener('mousemove', (e) => {
	const now = Date.now();
	if (now - lastRainTime < 25) return;
	lastRainTime = now;

	const drop = document.createElement('div');
	drop.className = 'spotify-rain';
	drop.style.left = `${e.clientX}px`;
	drop.style.top = `${e.clientY}px`;

	const randomDrift = (Math.random() - 0.5) * 50;
	drop.style.setProperty('--drift', `${randomDrift}px`);

	document.body.appendChild(drop);

	setTimeout(() => {
		drop.remove();
	}, 800);
});
