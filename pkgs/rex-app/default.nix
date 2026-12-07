{
  lib,
  stdenvNoCC,
  fetchurl,
  _7zz,
}:
# Superlogical Rex for Mac, installed from the signed release DMG and kept
# unmodified. The `rex` CLI comes from the upstream `rex` flake input instead
# (modules/darwin/rex.nix). Sparkle can't update an app in the Nix store, so
# bump version, build and hash here. The newest release is the redirect target
# of https://blob.superlogical.com/download/rex-app/stable/latest.dmg.
# The app installs and updates its own server under
# ~/Library/Application Support/com.superlogical.rex, outside the store.
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "rex-app";
  version = "1.0.0";
  build = "2275";

  src = fetchurl {
    url = "https://dl.superlogical.com/public/rex-app/stable/Rex-${finalAttrs.version}-${finalAttrs.build}.dmg";
    hash = "sha256-bDkZ7sG1zKglqY/LvMSTadlmOuCRzz7IHbShTUCkbb0=";
  };

  # The DMG is LZMA-compressed (ULMO), which undmg can't read.
  nativeBuildInputs = [_7zz];
  unpackPhase = ''
    runHook preUnpack
    7zz x -snld "$src" >/dev/null
    runHook postUnpack
  '';
  sourceRoot = "Rex/Rex.app";

  dontConfigure = true;
  dontBuild = true;
  # Keep the code signature intact.
  dontFixup = true;

  installPhase = ''
    runHook preInstall
    mkdir -p $out/Applications/Rex.app
    cp -a . $out/Applications/Rex.app/
    runHook postInstall
  '';

  meta = {
    description = "Rex, the multiplexer for all work (macOS app)";
    homepage = "https://www.superlogical.com/rex";
    license = lib.licenses.unfree;
    platforms = ["aarch64-darwin" "x86_64-darwin"];
    sourceProvenance = [lib.sourceTypes.binaryNativeCode];
  };
})
