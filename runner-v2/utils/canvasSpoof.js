// Enhanced canvas fingerprint noise - dimension-sensitive
(function() {
  const getImageData = CanvasRenderingContext2D.prototype.getImageData;
  const toDataURL = HTMLCanvasElement.prototype.toDataURL;
  const toBlob = HTMLCanvasElement.prototype.toBlob;

  // Deterministic noise based on canvas dimensions
  function addNoise(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imageData = getImageData.call(ctx, 0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    // Add subtle noise to a few pixels based on dimensions
    const seed = (canvas.width * canvas.height) % 251;
    for (let i = 0; i < 10; i++) {
      const idx = ((seed * (i + 1)) % (data.length / 4)) * 4;
      data[idx] = (data[idx] + ((seed + i) % 3)) % 256;     // R
      data[idx + 1] = (data[idx + 1] + ((seed + i) % 3)) % 256; // G
      data[idx + 2] = (data[idx + 2] + ((seed + i) % 3)) % 256; // B
    }

    ctx.putImageData(imageData, 0, 0);
  }

  // Override toDataURL
  HTMLCanvasElement.prototype.toDataURL = function(...args) {
    addNoise(this);
    return toDataURL.apply(this, args);
  };

  // Override toBlob
  HTMLCanvasElement.prototype.toBlob = function(...args) {
    addNoise(this);
    return toBlob.apply(this, args);
  };

  // Also override getImageData to add noise on read
  CanvasRenderingContext2D.prototype.getImageData = function(...args) {
    const imageData = getImageData.apply(this, args);
    const data = imageData.data;

    // Add very subtle noise
    for (let i = 0; i < data.length; i += 100) {
      data[i] = (data[i] + (Math.random() > 0.5 ? 1 : 0)) % 256;
    }

    return imageData;
  };
})();
