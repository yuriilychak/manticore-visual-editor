# Bitmap font editor

This directory contains the support packages migrated from `snowb-bmf` at commit `a463cd9a3f4199b60932e85175cbce9e228ff845`. The original code is licensed under MIT; see [LICENSE](LICENSE).

The bitmap font GUI now lives in `apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/BitmapFontDetails/editor`. The desktop editor renders it directly in the bitmap font dialog, passing the asset's child font sources and saved `project.mbfp` data as props. The GUI saves updated project data through a callback to the desktop asset store.

The preview's Generate action writes the runtime bitmap font binary and paired PNG, DXT5, and ETC2 atlas files. Legacy BMFont text, XML, JSON, binary, C, and ZIP exporters and Littera import have been removed. The remaining Snow BMF packages support font rendering and runtime generation. Native `.mbfp` project encoding and decoding live in the desktop editor.
