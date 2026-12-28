{
  description = "Chun's flake";

  ## NOTE: As much as possible, all of the inputs should just follow nixpkgs so everything is a consistent build.
  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs?ref=nixos-unstable";
    chaotic.url = "github:chaotic-cx/nyx/nyxpkgs-unstable";
    nixos-hardware.url = "github:NixOS/nixos-hardware/master";
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # macOS system configuration
    nix-darwin = {
      url = "github:nix-darwin/nix-darwin/master";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # Scrolling windows through Hammerspoon; source pinned in flake.lock.
    paperwm = {
      url = "github:mogenson/PaperWM.spoon";
      flake = false;
    };

    nix-index-database = {
      url = "github:nix-community/nix-index-database";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # WSL Support
    nixos-wsl.url = "github:nix-community/NixOS-WSL/main";

    # sop-nix
    sops-nix = {
      url = "github:Mic92/sops-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    ## Non-nixpkgs Applications
    # AI coding agents and desktop apps (claude-code, codex, claude-desktop, ...).
    # Deliberately not following nixpkgs: upstream only builds and caches
    # against its own pin, and codex/crush/t3code are source builds that would
    # otherwise compile locally on every nixpkgs bump.
    llm-agents.url = "github:numtide/llm-agents.nix";
    zen-browser.url = "github:0xc000022070/zen-browser-flake";
    minegrub-theme.url = "github:Lxtharia/minegrub-theme";
    minecraft-plymouth-theme.url = "github:nikp123/minecraft-plymouth-theme";
    noctalia = {
      url = "github:noctalia-dev/noctalia/v5.7.0";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Pinned Noctalia plugin sources, exposed to Noctalia as read-only path sources.
    noctalia-official-plugins = {
      url = "github:noctalia-dev/official-plugins";
      flake = false;
    };
    noctalia-community-plugins = {
      url = "github:noctalia-dev/community-plugins";
      flake = false;
    };
    # Greptile's public skills (MIT); modules/home/ai.nix links in greploop.
    greptile-skills = {
      url = "github:greptileai/skills";
      flake = false;
    };
    # PlanetScale's agent skills (planetscale-* dirs); modules/home/greptile.nix links them in.
    planetscale-skills = {
      url = "github:planetscale/skills";
      flake = false;
    };
    torlink.url = "github:baairon/torlink";
    # Superlogical Rex CLI and Home Manager module (prebuilt, stable channel).
    # flake.lock records the immutable release URL; `nix flake update rex` moves it.
    rex = {
      url = "https://pkgs.superlogical.com/rex/nix/stable.tar.gz";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Local voice dictation; upstream asks to follow nixpkgs so Vulkan finds
    # drivers built against the same glibc.
    # Pinned to a release tag: main can carry failing tests, and every main
    # commit means a full Rust rebuild. Bump the tag for a new release.
    hex = {
      url = "github:anomalyco/hex/v3.8.1";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.home-manager.follows = "home-manager";
    };
    # Paid cursor themes (private repo; fetched over SSH as the user).
    cursors = {
      url = "git+ssh://git@github.com/gunbux/cursors";
      flake = false;
    };
    # Screenshots, OCR and ask-about-screen (private repo; fetched over SSH as the user).
    glance = {
      url = "git+ssh://git@github.com/gunbux/glance";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Granola-style meeting notes on Hex (private repo; fetched over SSH as the user).
    muesli = {
      url = "git+ssh://git@github.com/gunbux/muesli";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Local PR review dashboard (private repo; fetched over SSH as the user).
    prview = {
      url = "git+ssh://git@github.com/gunbux/prview";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Packages kept out of this public repo (private repo; fetched over SSH as the user).
    dotnix-private = {
      url = "git+ssh://git@github.com/gunbux/dotnix-private";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = {...} @ inputs: let
    system = "x86_64-linux";

    ## Custom overlays for specific packages
    overlays = {
      custom-packages = final: prev: {
        ## supergfxctl with a reverted version because of a regression in latest.
        supergfxctl = prev.callPackage ./pkgs/supergfxctl/default.nix {};
        scx-manager = prev.callPackage ./pkgs/scx_manager/default.nix {};
        # Swing integration tests need the full JDK's font manager.
        ninjabrain-bot = prev.ninjabrain-bot.override {
          maven = prev.maven.override {jdk_headless = prev.jdk21;};
        };
        ## wakatime-cli release binary; nixpkgs lags behind (modules/home/wakatime.nix)
        wakatime-cli = prev.callPackage ./pkgs/wakatime-cli/default.nix {};
        hex = prev.callPackage ./pkgs/hex/default.nix {
          upstreamHex = inputs.hex.packages.${prev.stdenv.hostPlatform.system}.default;
        };
        ## Pokémon sprite greeting for interactive shells
        pokego = prev.callPackage ./pkgs/pokego/default.nix {};
        ## Fun cursor
        banana-cursor-dreams = prev.callPackage ./pkgs/banana-cursor-dreams/default.nix {};
        ## Paid cursors from the private `cursors` input (modules/home/cursor.nix)
        chunky-cursors = prev.callPackage ./pkgs/chunky-cursors/default.nix {src = inputs.cursors;};
        ## Herald - terminal-based email client
        herald = prev.callPackage ./pkgs/herald/default.nix {};
        ## Delta - AI-native code editor from Zed (binary release)
        delta-editor = prev.callPackage ./pkgs/delta-editor/default.nix {};
        devin-cli = prev.callPackage ./pkgs/devin-cli/default.nix {
          upstreamDevin = prev.devin-cli;
        };
        devin-desktop = prev.callPackage ./pkgs/devin-desktop/default.nix {
          upstreamDevin = prev.devin-desktop;
        };
        ## Patched llm-agents source build with T3 Connect enabled.
        t3code-desktop = prev.callPackage ./pkgs/t3code-desktop/default.nix {
          upstreamT3code = inputs.llm-agents.packages.${prev.stdenv.hostPlatform.system}.t3code;
          upstreamDesktop = inputs.llm-agents.packages.${prev.stdenv.hostPlatform.system}.t3code-desktop;
        };
        ## PostHog CLI (not in nixpkgs)
        posthog-cli = prev.callPackage ./pkgs/posthog-cli/default.nix {};
        ## nixpkgs commitizen 4.19.4 pins deprecated<2 against deprecated 3, and two snapshot
        ## tests miss their files under the newer pytest-regressions. Drop once nixpkgs fixes it.
        commitizen = prev.commitizen.overridePythonAttrs (old: {
          pythonRelaxDeps = (old.pythonRelaxDeps or []) ++ ["deprecated"];
          disabledTests = (old.disabledTests or []) ++ ["test_breaking_change_content_v1_beta"];
        });
        ## Reads T3 Code agent activity for the Noctalia t3-activity plugin
        t3-activity = prev.callPackage ./pkgs/t3-activity/default.nix {};
        ## Lets the T3 Ask Garmin watch app answer T3 Code questions
        t3-ask-bridge = prev.callPackage ./pkgs/t3-ask-bridge/default.nix {};
        ## Official headless runtime and rootless watch gateway OCI images.
        t3-headless = final.callPackage ./pkgs/t3-headless/default.nix {};
        t3-watch-gateway = final.callPackage ./pkgs/t3-watch-gateway/default.nix {};
        ## Greptile CLI (npm package, not in nixpkgs)
        greptile-cli = prev.callPackage ./pkgs/greptile-cli/default.nix {};
        ## Capy Dock release binary, kept unmodified (modules/home/capy.nix)
        capy-dock = prev.callPackage ./pkgs/capy-dock/default.nix {};
        capy-desktop = prev.callPackage ./pkgs/capy-desktop/default.nix {};
        ## Superlogical Rex Mac app, signed DMG kept unmodified (modules/darwin/rex.nix)
        rex-app = prev.callPackage ./pkgs/rex-app/default.nix {};
        ## Garmin Connect MCP server (not in nixpkgs)
        garmin-mcp = prev.callPackage ./pkgs/garmin-mcp/default.nix {};
      };
    };

    ## Home Manager settings shared by every NixOS and nix-darwin host.
    homeManagerDefaults = {pkgs, ...}: {
      home-manager = {
        useGlobalPkgs = true;
        useUserPackages = true;
        extraSpecialArgs = {inherit inputs;};
        # A stray file at a newly managed path otherwise aborts activation.
        # Numbered backups never collide, so repeated switches keep working.
        backupCommand = pkgs.writeShellScript "hm-backup" ''
          exec ${pkgs.coreutils}/bin/mv --backup=numbered -- "$1" "$1.hm-backup"
        '';
      };
    };

    ## Configs for ASUS Zephyrus G14
    g14Config = inputs.nixpkgs.lib.nixosSystem {
      inherit system;
      specialArgs = {
        inherit inputs;
      };
      modules = [
        inputs.chaotic.nixosModules.default
        inputs.minegrub-theme.nixosModules.default
        ./hosts/g14/default.nix
        homeManagerDefaults
        ./modules/cosmic.nix
        ./modules/browser-runtime.nix
        ./modules/niri.nix
        ./modules/sops.nix
        {
          nixpkgs.overlays = [overlays.custom-packages];
          home-manager.users.chun.imports = [./hosts/g14/home.nix];
        }
      ];
    };

    ## Configs for Lenovo Legion 5 (2021)
    legionConfig = inputs.nixpkgs.lib.nixosSystem {
      inherit system;
      specialArgs = {
        inherit inputs;
      };
      modules = [
        inputs.chaotic.nixosModules.default
        inputs.minegrub-theme.nixosModules.default
        ./hosts/legion/default.nix
        homeManagerDefaults
        ./modules/cosmic.nix
        ./modules/browser-runtime.nix
        ./modules/niri.nix
        ./modules/sops.nix
        {
          nixpkgs.overlays = [
            overlays.custom-packages
          ];
          home-manager.users.chun.imports = [./hosts/legion/home.nix];
        }
      ];
    };

    ## Configs for Framework 12
    fw12Config = inputs.nixpkgs.lib.nixosSystem {
      inherit system;
      specialArgs = {
        inherit inputs;
      };
      modules = [
        inputs.chaotic.nixosModules.default
        inputs.minegrub-theme.nixosModules.default
        ./hosts/fw12/default.nix
        homeManagerDefaults
        ./modules/cosmic.nix
        ./modules/rex.nix
        ./modules/browser-runtime.nix
        ./modules/niri.nix
        ./modules/sops.nix
        {
          nixpkgs.overlays = [overlays.custom-packages];
          home-manager.users.chun.imports = [./hosts/fw12/home.nix];
        }
      ];
    };

    ## WSL Configs
    wsl = inputs.nixpkgs.lib.nixosSystem {
      inherit system;
      pkgs = import inputs.nixpkgs {
        inherit system;
        config.allowUnfree = true;
      };
      modules = [
        inputs.nixos-wsl.nixosModules.default
        inputs.home-manager.nixosModules.home-manager
        inputs.sops-nix.nixosModules.sops
        ./modules/nix.nix
        ./modules/wsl.nix
        homeManagerDefaults
        {
          nixpkgs.overlays = [overlays.custom-packages];
          home-manager.users.chun.imports = [
            ./modules/home/base.nix
          ];
        }
      ];
    };
    ## nix-darwin configs. Every Mac shares modules/darwin/workstation.nix.
    mkDarwin = host:
      inputs.nix-darwin.lib.darwinSystem {
        specialArgs = {
          inherit inputs;
        };
        modules = [
          inputs.home-manager.darwinModules.home-manager
          ./hosts/${host}/default.nix
          homeManagerDefaults
          {nixpkgs.overlays = [overlays.custom-packages];}
        ];
      };

    ## Shared package set for devshells.
    shellPkgs = import inputs.nixpkgs {
      inherit system;
      config.allowUnfree = true;
      overlays = [overlays.custom-packages];
    };
    watchImages = shellPkgs.callPackage ./pkgs/t3-watch-gateway/images.nix {};
  in {
    packages.${system} = {
      inherit (shellPkgs) t3-ask-bridge t3-headless t3-watch-gateway;
      t3-ask-bridge-image = watchImages.bridge;
      t3-watch-gateway-image = watchImages.gateway;
    };
    ## Project devshells: `nix develop ~/dotnix#<name>`
    devShells.${system} = {
      firecracker-eks = import ./shells/firecracker-eks.nix {pkgs = shellPkgs;};
    };

    ## Build all these nixos configs.
    nixosConfigurations = {
      "chun-lappy" = g14Config;
      "legion-nix" = legionConfig;
      "fw12" = fw12Config;
      "wsl" = wsl;
    };

    ## Build with `nh darwin switch . -H <host>`.
    darwinConfigurations = {
      "greptile-mac" = mkDarwin "greptile-mac"; # Work MacBook
      "mac-mini" = mkDarwin "mac-mini";
    };

    homeConfigurations = {
      "non-nixos" = inputs.home-manager.lib.homeManagerConfiguration {
        pkgs = import inputs.nixpkgs {
          inherit system;
          config.allowUnfree = true;
          overlays = [overlays.custom-packages];
        };
        modules = [
          {
            home = {
              username = "chun";
              homeDirectory = "/home/chun";
              stateVersion = "23.05";
            };
          }
          ./modules/home/base.nix
        ];
        extraSpecialArgs = {
          inherit inputs;
        };
      };

      ## Debian server (germaine) with shared agent CLI configuration
      "germ" = inputs.home-manager.lib.homeManagerConfiguration {
        pkgs = import inputs.nixpkgs {
          inherit system;
          config.allowUnfree = true;
          overlays = [overlays.custom-packages];
        };
        modules = [./hosts/germ/home.nix];
        extraSpecialArgs = {
          inherit inputs;
        };
      };
    };
  };
}
