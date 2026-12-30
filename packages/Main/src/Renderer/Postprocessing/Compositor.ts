import {
    HalfFloatType,
    type Camera,
    type Object3D,
    type OrthographicCamera,
    type PerspectiveCamera,
    type Scene,
    type WebGLRenderer,
} from 'three';
import { CopyPass, EffectComposer, RenderPass } from 'postprocessing';
import { PointCloudPass } from './PointCloudPass';

interface CompositorLayer {
    isPointCloudLayer?: boolean;
    visible: boolean;
    group: Object3D;
}

interface CompositorView {
    scene: Scene;
    camera3D: Camera;
    getLayers(filter?: (layer: CompositorLayer) => boolean): CompositorLayer[];
}

/**
 * Owns the post-processing of a view.
 *
 * It wraps the scene `EffectComposer`, on which external code (e.g.
 * `RealisticSky`) can add its own passes, and makes the point clouds be
 * rendered apart from the rest of the scene when Eye-Dome Lighting is enabled:
 * point clouds are rendered in their own buffer, shaded, then composited with
 * depth testing right after the scene render pass.
 *
 * When EDL is disabled (or there are no visible point cloud layers), the
 * composer is left exactly as external code configured it.
 * @experimental
 */
class Compositor {
    /** The scene composer, on which external passes can be added. */
    readonly composer: EffectComposer;

    /** Whether point clouds are rendered apart and shaded with EDL. */
    edlEnabled = false;

    private _scenePass: RenderPass | null = null;
    private _pointCloudPass: PointCloudPass | null = null;
    private _copyPass: CopyPass | null = null;

    /**
     * The point cloud pass, giving access to its `edl` settings. It is
     * created the first time a point cloud is rendered with EDL enabled, and
     * is null until then.
     * @returns The point cloud pass, or null if not created yet.
     */
    get pointCloudPass(): PointCloudPass | null {
        return this._pointCloudPass;
    }

    constructor(renderer: WebGLRenderer) {
        // Use floating-point render buffer, as radiance/luminance will be stored here.
        this.composer = new EffectComposer(renderer, {
            frameBufferType: HalfFloatType,
        });
    }

    /**
     * Renders the view through the composer if it has anything to do.
     * @param view - The view to render.
     * @returns false if there is nothing to do, in which case the caller
     * should render the scene directly.
     */
    render(view: CompositorView): boolean {
        const groups = this.edlEnabled ?
            view.getLayers(l => !!l.isPointCloudLayer && l.visible).map(l => l.group) :
            [];

        if (groups.length > 0) {
            this._enable(view, groups);
        } else {
            this._disable();
        }

        if (this.composer.passes.length === 0) { return false; }

        if (groups.length === 0) {
            this.composer.render();
            return true;
        }

        // The scene pass must not see the point clouds.
        const visibility = groups.map(g => g.visible);
        try {
            for (const group of groups) { group.visible = false; }
            this.composer.render();
        } finally {
            groups.forEach((g, i) => { g.visible = visibility[i]; });
        }
        return true;
    }

    setSize(width: number, height: number) {
        this.composer.setSize(width, height);
    }

    dispose() {
        this.composer.dispose();
        this._scenePass?.dispose();
        this._pointCloudPass?.dispose();
        this._copyPass?.dispose();
    }

    private _enable(view: CompositorView, groups: Object3D[]) {
        const { composer } = this;
        const scene = view.scene;
        const camera = view.camera3D as PerspectiveCamera | OrthographicCamera;

        const pass = this._pointCloudPass ??= new PointCloudPass(scene, camera);
        pass.setup(scene, camera, groups);

        const passes = composer.passes;
        const externalSceneIndex = () =>
            passes.findIndex(p => p instanceof RenderPass && p !== this._scenePass);

        // Use the scene pass of external code if any, ours otherwise.
        let sceneIndex = externalSceneIndex();
        if (sceneIndex !== -1) {
            if (this._scenePass) { composer.removePass(this._scenePass); }
        } else {
            this._scenePass ??= new RenderPass(scene, camera);
            if (passes[0] !== this._scenePass) {
                composer.removePass(this._scenePass);
                composer.addPass(this._scenePass, 0);
            }
        }
        sceneIndex = Math.max(externalSceneIndex(), 0);

        // The point clouds go right after the scene pass.
        if (passes[sceneIndex + 1] !== pass) {
            composer.removePass(pass);
            sceneIndex = Math.max(externalSceneIndex(), 0);
            composer.addPass(pass, sceneIndex + 1);
        }

        // Composited in place, so something must output to the screen.
        const needsCopy = passes.slice(sceneIndex + 2).every(p => p === this._copyPass);
        if (needsCopy) {
            this._copyPass ??= new CopyPass();
            if (passes[passes.length - 1] !== this._copyPass) {
                composer.removePass(this._copyPass);
                composer.addPass(this._copyPass);
            }
        } else if (this._copyPass) {
            composer.removePass(this._copyPass);
        }
    }

    private _disable() {
        for (const pass of [this._scenePass, this._pointCloudPass, this._copyPass]) {
            if (pass && this.composer.passes.includes(pass)) {
                this.composer.removePass(pass);
            }
        }
    }
}

export { Compositor };
