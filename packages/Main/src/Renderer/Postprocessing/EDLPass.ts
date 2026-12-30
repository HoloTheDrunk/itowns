import {
    NoBlending,
    ShaderMaterial,
    UniformsUtils,
    PerspectiveCamera,
    type OrthographicCamera,
    type Texture,
    type WebGLRenderer,
    type WebGLRenderTarget,
} from 'three';
import { Pass } from 'postprocessing';
import { EDLShader } from './EDLShader';

/**
 * Generates a kernel of evenly distributed 2D sample directions around a
 * circle.
 *
 * @param kernelSize - Number of sample directions
 * @returns a flat array of (x, y) pairs
 */
function generateKernel(kernelSize: number): Float32Array {
    const kernel = new Float32Array(kernelSize * 2);

    for (let i = 0; i < kernelSize; ++i) {
        const angle = (2 * Math.PI * i) / kernelSize;
        kernel[(i * 2) + 0] = Math.cos(angle);
        kernel[(i * 2) + 1] = Math.sin(angle);
    }

    return kernel;
}

// Algorithm by Christian Boucheny. See:
// - Phd thesis (page 115-127, french):
//   https://tel.archives-ouvertes.fr/tel-00438464/document
// - Implementation in Cloud Compare (last update 2022):
//   https://github.com/CloudCompare/CloudCompare/tree/master/plugins/core/GL/qEDL/shaders/EDL
// Parameters by Markus Schuetz (Potree). See:
// - Master thesis (pages 38-41):
//   https://www.cg.tuwien.ac.at/research/publications/2016/SCHUETZ-2016-POT/SCHUETZ-2016-POT-thesis.pdf
// - Implementation in Potree (last update 2019):
//   https://github.com/potree/potree/blob/develop/src/materials/shaders/edl.fs

/**
 * Eye-Dome Lighting pass, for the `postprocessing` `EffectComposer`.
 *
 * Reads the color and depth of the input buffer and writes shaded color to the
 * output buffer. Pixels without geometry are written fully transparent. If the
 * input buffer has no depth texture, one must be provided through
 * `setDepthTexture`.
 * @experimental
 */
class EDLPass extends Pass {
    /** Camera of the rendered view (not the fullscreen quad camera). */
    viewCamera: PerspectiveCamera | OrthographicCamera;
    private _kernel: Float32Array;
    private _depthTexture: Texture | null = null;
    private edlMaterial: ShaderMaterial;

    constructor(
        camera: PerspectiveCamera | OrthographicCamera,
        kernelSize = 8,
    ) {
        super('EDLPass');

        this.needsSwap = true;
        this.needsDepthTexture = true;

        this.viewCamera = camera;

        this._kernel = generateKernel(kernelSize);

        this.edlMaterial = new ShaderMaterial({
            defines: { ...EDLShader.defines },
            uniforms: UniformsUtils.clone(EDLShader.uniforms),
            vertexShader: EDLShader.vertexShader,
            fragmentShader: EDLShader.fragmentShader,
            blending: NoBlending,
            depthWrite: false,
            depthTest: false,
        });

        this.edlMaterial.defines.KERNEL_SIZE = kernelSize;
        this.edlMaterial.defines.PERSPECTIVE_CAMERA =
            camera instanceof PerspectiveCamera ? 1 : 0;

        const uniforms = this.edlMaterial.uniforms;
        uniforms.kernel.value = this._kernel;
        uniforms.cameraNear.value = this.viewCamera.near;
        uniforms.cameraFar.value = this.viewCamera.far;

        this.fullscreenMaterial = this.edlMaterial;
    }

    override setDepthTexture(depthTexture: Texture) {
        this._depthTexture = depthTexture;
    }

    override getDepthTexture(): Texture {
        return this._depthTexture as Texture;
    }

    override setSize(width: number, height: number) {
        this.edlMaterial.uniforms.resolution.value.set(width, height);
    }

    get strength(): number {
        return this.edlMaterial.uniforms.edlStrength.value;
    }

    set strength(value: number) {
        this.edlMaterial.uniforms.edlStrength.value = value;
    }

    get kernelRadius(): number {
        return this.edlMaterial.uniforms.kernelRadius.value;
    }

    set kernelRadius(value: number) {
        this.edlMaterial.uniforms.kernelRadius.value = value;
    }

    override render(
        renderer: WebGLRenderer,
        inputBuffer: WebGLRenderTarget,
        outputBuffer: WebGLRenderTarget,
    ) {
        const material = this.edlMaterial;

        const logDepth = renderer.capabilities.logarithmicDepthBuffer;
        if (material.defines.LOG_DEPTH !== logDepth) {
            material.defines.LOG_DEPTH = logDepth;
            material.needsUpdate = true;
        }

        material.uniforms.cameraNear.value = this.viewCamera.near;
        material.uniforms.cameraFar.value = this.viewCamera.far;
        material.uniforms.tDepth.value =
            this._depthTexture ?? inputBuffer.depthTexture;
        material.uniforms.tDiffuse.value = inputBuffer.texture;

        renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer);
        renderer.render(this.scene, this.camera);
    }

    dispose() {
        this.edlMaterial.dispose();
        super.dispose();
    }
}

export { EDLPass };
