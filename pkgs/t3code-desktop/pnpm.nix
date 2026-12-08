{
  lib,
  stdenv,
  stdenvNoCC,
  fetchurl,
  autoPatchelfHook,
  makeWrapper,
  nodejs_26,
}: let
  version = "12.26.0";
  platforms = {
    x86_64-linux = {
      target = "linux-x64";
      hash = "sha512-MZiMSTkC8buH3EGfkDootc2WvE/5tUzXhrM6hVcCgDWS7WbU7AefjLAp7hEjBw74E88JXglp7d+A0BSbRt91yA==";
    };
    aarch64-linux = {
      target = "linux-arm64";
      hash = "sha512-UrKGXpcTmvm7S8nEMCcJk0nRq/GtuJU+bhYaXtjQ/9nKT9HEINmMLEZJeli9wfgfgr+cWP1hv4SPhgZAOERX/w==";
    };
    aarch64-darwin = {
      target = "darwin-arm64";
      hash = "sha512-pk0zRMEYZUf63PSn9sc9IQ8tLixHRpAGem34qyKAYtTKELcbufQ2X271MlS6EJbGiciFC21Wea3h3wWBra1vHQ==";
    };
  };
  platform = platforms.${stdenvNoCC.hostPlatform.system};
in
  stdenvNoCC.mkDerivation {
    pname = "t3code-pnpm";
    inherit version;

    src = fetchurl {
      url = "https://registry.npmjs.org/@pnpm/exe.${platform.target}/-/exe.${platform.target}-${version}.tgz";
      inherit (platform) hash;
    };

    nativeBuildInputs =
      [makeWrapper]
      ++ lib.optionals stdenvNoCC.hostPlatform.isLinux [autoPatchelfHook];
    buildInputs = lib.optionals stdenvNoCC.hostPlatform.isLinux [stdenv.cc.cc.lib];
    dontConfigure = true;
    dontBuild = true;
    dontStrip = true;

    installPhase = ''
      runHook preInstall
      install -Dm755 pnpm $out/bin/pnpm
      makeWrapper $out/bin/pnpm $out/bin/pnpx --add-flags dlx
      ln -s pnpm $out/bin/pn
      ln -s pnpx $out/bin/pnx
      runHook postInstall
    '';

    passthru = {
      majorVersion = "12";
      nodejs-slim = nodejs_26;
    };

    meta = {
      description = "Exact pnpm toolchain required by T3 Code";
      homepage = "https://pnpm.io";
      license = lib.licenses.mit;
      mainProgram = "pnpm";
      platforms = builtins.attrNames platforms;
      sourceProvenance = [lib.sourceTypes.binaryNativeCode];
    };
  }
