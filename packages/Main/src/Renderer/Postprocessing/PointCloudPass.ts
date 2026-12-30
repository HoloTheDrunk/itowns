import {
    DepthTexture,
    HalfFloatType,
    WebGLRenderTarget,
    Color,
    type Camera,
    type Object3D,
    type OrthographicCamera,
    type PerspectiveCamera,
    type Scene,
    type WebGLRenderer,
} from 'three';
import { Pass } from 'postprocessing';
import { EDLPass } from './EDLPass';
import { DepthCompositePass } from './DepthCompositePass';

/**
 * three.js layer on which point cloud objects are tagged, to render them
 * apart from the rest of the scene.
 */
export const POINT_CLOUD_LAYER = 8;

const clearColor = new Color();

/**
 * Renders the point clouds of a scene on their own, applies Eye-Dome Lighting
 * to the result, then composites it over the input buffer with depth testing.
 *
 * It must be placed right after the pass rendering the rest of the scene,
 * which must not render the point cloud groups (hidden by the
 * {@link Compositor} for the duration of the composer render).
 */
class PointCloudPass extends Pass {
    edl: EDLPass;

    private _composite: DepthCompositePass;
    private _pointsTarget: WebGLRenderTarget;
    private _edlTarget: WebGLRenderTarget;
    private _viewScene: Scene;
    private _viewCamera: Camera;
    private _groups: Object3D[] = [];

    constructor(
        scene: Scene,
        camera: PerspectiveCamera | OrthographicCamera,
    ) {
        super('PointCloudPass');

        // Draws over the input buffer, no swap needed.
        this.needsSwap = false;

        this._viewScene = scene;
        this._viewCamera = camera;

        this.edl = new EDLPass(camera);
        this._composite = new DepthCompositePass();

        this._pointsTarget = new WebGLRenderTarget(1, 1, {
            type: HalfFloatType,
            depthBuffer: true,
            depthTexture: new DepthTexture(1, 1),
        });
        this._edlTarget = new WebGLRenderTarget(1, 1, {
            type: HalfFloatType,
            depthBuffer: false,
        });
    }

    /**
     * Sets what to render for the next frame.
     * @param scene - The scene containing the point clouds.
     * @param camera - The camera of the view.
     * @param groups - The point cloud object groups, tagged on
     * {@link POINT_CLOUD_LAYER}.
     */
    setup(
        scene: Scene,
        camera: PerspectiveCamera | OrthographicCamera,
        groups: Object3D[],
    ) {
        this._viewScene = scene;
        this._viewCamera = camera;
        this.edl.viewCamera = camera;
        this._groups = groups;
    }

    override setSize(width: number, height: number) {
        this._pointsTarget.setSize(width, height);
        this._edlTarget.setSize(width, height);
        this.edl.setSize(width, height);
    }

    override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget) {
        this._renderPoints(renderer);

        this.edl.render(renderer, this._pointsTarget, this._edlTarget);

        this._composite.colorTexture = this._edlTarget.texture;
        this._composite.depthTexture = this._pointsTarget.depthTexture as DepthTexture;
        this._composite.render(renderer, inputBuffer);
    }

    private _renderPoints(renderer: WebGLRenderer) {
        const scene = this._viewScene;
        const camera = this._viewCamera;

        const previousTarget = renderer.getRenderTarget();
        const previousAlpha = renderer.getClearAlpha();
        renderer.getClearColor(clearColor);
        const previousMask = camera.layers.mask;
        const previousBackground = scene.background;
        const previousVisibility = this._groups.map(g => g.visible);

        try {
            for (const group of this._groups) { group.visible = true; }
            camera.layers.set(POINT_CLOUD_LAYER);
            scene.background = null;

            renderer.setRenderTarget(this._pointsTarget);
            renderer.setClearColor(0x000000, 0);
            renderer.clear(true, true, false);
            renderer.render(scene, camera);
        } finally {
            this._groups.forEach((g, i) => { g.visible = previousVisibility[i]; });
            camera.layers.mask = previousMask;
            scene.background = previousBackground;
            renderer.setClearColor(clearColor, previousAlpha);
            renderer.setRenderTarget(previousTarget);
        }
    }

    dispose() {
        this.edl.dispose();
        this._composite.dispose();
        this._pointsTarget.dispose();
        this._edlTarget.dispose();
        super.dispose();
    }
}

export { PointCloudPass };
