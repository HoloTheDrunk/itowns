import {
    CustomBlending,
    LessEqualDepth,
    OneFactor,
    OneMinusSrcAlphaFactor,
    ShaderMaterial,
    type Texture,
    type WebGLRenderer,
    type WebGLRenderTarget,
} from 'three';
import { Pass } from 'postprocessing';

const vertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;

varying vec2 vUv;

void main() {
    float depth = texture2D(tDepth, vUv).x;

    // Nothing was drawn here.
    if (depth >= 1.0) {
        discard;
    }

    gl_FragColor = texture2D(tColor, vUv);
    gl_FragDepth = depth;
}
`;

/**
 * Composites a color/depth texture pair over the input buffer, in place.
 *
 * The depth values of both sources must come from the same depth convention
 * (same camera, same logarithmic depth setting), as the comparison is done by
 * the depth test of the input buffer itself. The color is expected to be
 * premultiplied by alpha. The input buffer depth is updated with the winning
 * depth so that following passes see the composited depth.
 */
class DepthCompositePass extends Pass {
    private _material: ShaderMaterial;

    constructor() {
        super('DepthCompositePass');

        // Draws over the input buffer, no swap needed.
        this.needsSwap = false;

        this._material = new ShaderMaterial({
            uniforms: {
                tColor: { value: null as Texture | null },
                tDepth: { value: null as Texture | null },
            },
            vertexShader,
            fragmentShader,
            blending: CustomBlending,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
            blendSrcAlpha: OneFactor,
            blendDstAlpha: OneMinusSrcAlphaFactor,
            depthTest: true,
            depthWrite: true,
            depthFunc: LessEqualDepth,
        });

        this.fullscreenMaterial = this._material;
    }

    set colorTexture(texture: Texture) {
        this._material.uniforms.tColor.value = texture;
    }

    set depthTexture(texture: Texture) {
        this._material.uniforms.tDepth.value = texture;
    }

    override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget) {
        renderer.setRenderTarget(inputBuffer);
        renderer.render(this.scene, this.camera);
    }

    dispose() {
        this._material.dispose();
        super.dispose();
    }
}

export { DepthCompositePass };
