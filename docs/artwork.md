# Watch artwork

For watches without a photo, Safe chooses one of four [SVG illustrations](../src/art/) using the brand and model. These generic drawings are decorative and never enter the database. The first uploaded photo replaces the drawing.

The browser and container tests use [a generated still life](../tests/fixtures/first-watch.webp) as a sample upload. The built-in imagegen tool generated the image with the following prompt. Sharp encoded the result as WebP.

> Square editorial still life for a private watch catalogue. Quiet, exquisite macro photograph of a single unbranded mid-century three-hand dress wristwatch resting diagonally in a deep forest green almost black suede watch safe, set into one cushioned slot. Slightly overhead three-quarter view. The whole ivory grained dial is in focus, precisely centered just right of center, occupying 54 percent of image width. Understated gold applied baton hour markers and slender polished dauphine hands at ten past ten. Beautifully sculpted pale gold case, ridged winding crown, dark chestnut subtly grained leather strap curving out of frame at upper right and lower left. One soft streak of warm grazing light from upper left skims the bezel. Deep shadows and tactile velvety texture, analog film, realistic optics, museum auction catalogue. No text, letters, logos, numerals, branding, watermarks, props or people.
