import { Vector2, type Texture } from 'three';

// Fullscreen triangle in clip space, as in the `postprocessing` library.
const vertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
#include <packing>

#ifdef USE_REVERSED_DEPTH_BUFFER
#define DEPTH_THRESHOLD 0.0
#else
#define DEPTH_THRESHOLD 1.0
#endif

uniform sampler2D tDepth;
uniform sampler2D tDiffuse;

uniform vec2 kernel[KERNEL_SIZE];

uniform vec2 resolution;
uniform float cameraNear;
uniform float cameraFar;

uniform float kernelRadius;
uniform float edlStrength;

varying vec2 vUv;

// Logarithm of the linear depth, whatever the depth buffer type.
float getLogDepth(const in vec2 screenPosition) {
    float fragCoordZ = texture2D(tDepth, screenPosition).x;
    #ifdef LOG_DEPTH
        // The logarithmic depth buffer already stores log2(1 + w) / log2(far + 1).
        return fragCoordZ * log2(cameraFar + 1.0);
    #elif PERSPECTIVE_CAMERA == 1
        float viewZ = perspectiveDepthToViewZ(fragCoordZ, cameraNear, cameraFar);
        return log2(max(viewZToOrthographicDepth(viewZ, cameraNear, cameraFar), 0.0000001));
    #else
        return log2(max(fragCoordZ, 0.0000001));
    #endif
}

void main() {
    float depth = texture2D(tDepth, vUv).x;

    // No point here, output transparent so stale content is overwritten.
    if (depth == DEPTH_THRESHOLD) {
        gl_FragColor = vec4(0.0);
        return;
    }

    vec4 color = texture2D(tDiffuse, vUv);

    float logDepth = getLogDepth(vUv);
    vec2 uvRadius = kernelRadius / resolution;

    float edl = 0.0;
    for (int i = 0; i < KERNEL_SIZE; ++i) {
        vec2 uvNeighbour = clamp(vUv + uvRadius * kernel[i], 0.0, 1.0);
        edl = edl + max(0.0, logDepth - getLogDepth(uvNeighbour));
    }
    edl = edl / float(KERNEL_SIZE);

    edl = exp(-edl * 300.0 * edlStrength);

    gl_FragColor = vec4(color.rgb * edl, color.a);
}
`;

const EDLShader = {
    name: 'EDLShader',

    defines: {
        KERNEL_SIZE: 8,
        PERSPECTIVE_CAMERA: 1,
        // Three.js omits defines set to false.
        LOG_DEPTH: false,
    },

    uniforms: {
        tDepth: { value: null as Texture | null },
        tDiffuse: { value: null as Texture | null },
        kernel: { value: null as Float32Array | null },
        resolution: { value: new Vector2() },
        cameraNear: { value: 0.1 },
        cameraFar: { value: 1000 },
        kernelRadius: { value: 1.5 },
        edlStrength: { value: 0.7 },
    },

    vertexShader,
    fragmentShader,
};

export { EDLShader };
