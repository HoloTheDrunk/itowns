import assert from 'assert';

// Renders the view and returns an array with one number per pixel of the
// drawing buffer: 1 if the pixel is pure red, 0 otherwise.
const renderRedMask = () => page.evaluate(() => new Promise((resolve) => {
    let renders = 0;
    function read() {
        // The first frame may have been scheduled before the latest changes.
        if (++renders < 2) {
            view.notifyChange(view.camera3D);
            return;
        }
        view.removeFrameRequester(itowns.MAIN_LOOP_EVENTS.AFTER_RENDER, read);

        const gl = view.renderer.getContext();
        const w = gl.drawingBufferWidth;
        const h = gl.drawingBufferHeight;
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);

        const mask = new Array(w * h);
        for (let i = 0; i < mask.length; i++) {
            mask[i] = (buf[i * 4] > 200 && buf[i * 4 + 1] < 60 && buf[i * 4 + 2] < 60) ? 1 : 0;
        }
        resolve(mask);
    }
    view.addFrameRequester(itowns.MAIN_LOOP_EVENTS.AFTER_RENDER, read);
    view.notifyChange(view.camera3D);
}));

const countRed = mask => mask.reduce((sum, v) => sum + v, 0);

const countDifferences = (a, b) => {
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) { diff++; }
    }
    return diff;
};

describe('pointcloud_edl', function _() {
    let result;
    before(async () => {
        await enableGLForTest();
        result = await loadExample('examples/potree_3d_map.html', this.fullTitle());
    });

    after(async () => {
        disableGLForTest();
    });

    it('should run', async () => {
        assert.ok(result);
    });

    it('should render point clouds apart and depth test them against the scene', async () => {
        await page.evaluate(() => itowns.CameraUtils.transformCameraToLookAtTarget(
            view,
            view.camera3D,
            {
                coord: new itowns.Coordinates('EPSG:4326', 144.9631, -37.8136, 0),
                range: 500,
                tilt: 40,
                heading: 0,
            },
            false,
        ));
        await waitUntilItownsIsIdle(this.fullTitle());

        // An opaque sphere in the middle of the buildings.
        await page.evaluate(() => {
            const target = itowns.CameraUtils
                .getTransformCameraLookingAtTarget(view, view.camera3D)
                .coord.as('EPSG:4978').toVector3();
            const sphere = new THREE.Mesh(
                new THREE.SphereGeometry(90, 32, 32),
                new THREE.MeshBasicMaterial({ color: 0xff0000 }),
            );
            sphere.name = 'edl_test_sphere';
            sphere.position.copy(target);
            sphere.frustumCulled = false;
            view.scene.add(sphere);
            sphere.updateMatrixWorld(true);
        });

        const pointCloudLayer = 'view.getLayers(l => l.isPointCloudLayer)[0]';
        const compositor = 'view.mainLoop.gfxEngine.compositor';

        // The sphere alone.
        await page.evaluate(`${pointCloudLayer}.visible = false`);
        const sphereOnly = await renderRedMask();
        await page.evaluate(`${pointCloudLayer}.visible = true`);

        // Default rendering, everything in a single pass.
        const reference = await renderRedMask();
        const passesBefore = await page.evaluate(`${compositor}.composer.passes.length`);

        // Point clouds rendered apart, shaded and composited.
        await page.evaluate(`${compositor}.edlEnabled = true`);
        const composited = await renderRedMask();
        const state = await page.evaluate(() => {
            const c = view.mainLoop.gfxEngine.compositor;
            return {
                passes: c.composer.passes.map(p => p.name),
                hasPointCloudPass: c.pointCloudPass !== null,
                logDepth: c.pointCloudPass?.edl.fullscreenMaterial.defines.LOG_DEPTH,
            };
        });

        // Back to the default rendering.
        await page.evaluate(`${compositor}.edlEnabled = false`);
        await renderRedMask();
        const passesAfter = await page.evaluate(`${compositor}.composer.passes.length`);

        await page.evaluate(() => {
            view.scene.remove(view.scene.getObjectByName('edl_test_sphere'));
        });

        assert.equal(passesBefore, 0);
        assert.deepEqual(state.passes, ['RenderPass', 'PointCloudPass', 'CopyPass']);
        assert.ok(state.hasPointCloudPass);
        assert.equal(passesAfter, 0);

        // The point cloud hides part of the sphere...
        const redSphereOnly = countRed(sphereOnly);
        const redReference = countRed(reference);
        assert.ok(redReference > 0, 'the sphere should be visible');
        assert.ok(redReference < redSphereOnly, 'points should occlude part of the sphere');

        // ...and the same part when rendered apart.
        const differences = countDifferences(reference, composited);
        assert.ok(
            differences < 0.02 * redReference,
            `${differences} pixels differ from the reference out of ${redReference} red pixels`,
        );
    });
});
