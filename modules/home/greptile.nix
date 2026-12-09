# Greptile (greptilia) local development toolchain
{
  config,
  inputs,
  lib,
  pkgs,
  ...
}: let
  # PlanetScale's agent skills, linked for Claude Code and other agents.
  planetscaleSkills = lib.filterAttrs (name: type: type == "directory" && lib.hasPrefix "planetscale-" name) (builtins.readDir inputs.planetscale-skills);
  planetscaleSkillFiles = lib.concatMapAttrs (name: _:
    lib.genAttrs [".agents/skills/${name}" ".claude/skills/${name}"] (_: {
      source = "${inputs.planetscale-skills}/${name}";
      force = true;
    }))
  planetscaleSkills;

  # greptilia requires an exact bun version; nixpkgs lags behind.
  # Bump alongside greptilia's onboarding requirement.
  bun-greptile = pkgs.bun.overrideAttrs (old: {
    version = "1.4.3";
    src = pkgs.fetchurl {
      url = "https://github.com/oven-sh/bun/releases/download/bun-v1.4.3/bun-darwin-aarch64.zip";
      hash = "sha256-gK/UwGm0am+o8+xSC+vHUKeEPkqNW5WD0prUNsAKNAM=";
    };
  });

  # greptilia's infra/terraform pins these versions in
  # .github/workflows/terraform-check.yml; a newer terraform writes state the
  # pinned one can't read. Bump alongside that workflow.
  terraform-greptile = pkgs.stdenvNoCC.mkDerivation {
    pname = "terraform";
    version = "1.15.8";
    src = pkgs.fetchurl {
      url = "https://releases.hashicorp.com/terraform/1.15.8/terraform_1.15.8_darwin_arm64.zip";
      hash = "sha256-8hARDFaYuU2AOnpjzbAlG1RVwVCEFHiAjiu7ND+V7Wg=";
    };
    nativeBuildInputs = [pkgs.unzip];
    sourceRoot = ".";
    installPhase = "install -Dm755 terraform $out/bin/terraform";
  };
  terragrunt-greptile = pkgs.stdenvNoCC.mkDerivation {
    pname = "terragrunt";
    version = "1.1.1";
    src = pkgs.fetchurl {
      url = "https://github.com/gruntwork-io/terragrunt/releases/download/v1.1.1/terragrunt_darwin_arm64";
      hash = "sha256-M5rAa/FuO0o4I5SmF0SXcAKWzEhaUXLON+unJecgyDw=";
    };
    dontUnpack = true;
    installPhase = "install -Dm755 $src $out/bin/terragrunt";
  };

  # Datadog's CLI, the only client greptilia's datadog skill allows (APM spans,
  # metrics, monitors). nixpkgs' `pup` is an unrelated HTML parser.
  datadog-pup = pkgs.stdenvNoCC.mkDerivation {
    pname = "datadog-pup";
    version = "3.0.3";
    src = pkgs.fetchurl {
      url = "https://github.com/DataDog/pup/releases/download/v3.0.3/pup_3.0.3_Darwin_arm64.tar.gz";
      hash = "sha256-tgqS8sAzqPOQTdoaiuNZP20vnLe/1zoGCflSzVYLHgU=";
    };
    sourceRoot = ".";
    installPhase = "install -Dm755 pup $out/bin/pup";
  };

  # `helmfile apply` shells out to the helm-diff plugin.
  helm-greptile = pkgs.wrapHelm pkgs.kubernetes-helm {
    plugins = [pkgs.kubernetes-helmPlugins.helm-diff];
  };

  # `tfplan-summary <plan.json>` says what a Terraform plan changes, in words:
  # each resource's changed attributes, and a widget diff for Datadog dashboards.
  tfplan-summary = pkgs.writers.writePython3Bin "tfplan-summary" {doCheck = false;} (builtins.readFile ../../config/tfplan-summary/tfplan-summary.py);

  # `tfplan-guard check <scope.json> <plan.json>` fails when a plan changes anything the reviewed plan did not.
  # Wizards apply only through it (tf_apply_reviewed). The build fails when its tests fail.
  tfplan-guard-bin = pkgs.writers.writePython3Bin "tfplan-guard" {doCheck = false;} (builtins.readFile ../../config/tfplan-guard/tfplan-guard.py);
  tfplan-guard = pkgs.runCommand "tfplan-guard" {nativeBuildInputs = [pkgs.python3];} ''
    TFPLAN_GUARD=${tfplan-guard-bin}/bin/tfplan-guard python3 -I ${../../config/tfplan-guard/test_tfplan_guard.py}
    mkdir -p $out/bin
    ln -s ${tfplan-guard-bin}/bin/tfplan-guard $out/bin/tfplan-guard
  '';

  # `ops-status` prints the Mac-local half of a Captain overview as JSON:
  # wizard stage progress, login sessions with renew commands, and open PRs.
  ops-status = pkgs.writeShellApplication {
    name = "ops-status";
    runtimeInputs = with pkgs; [coreutils findutils gnugrep gnused git gh jq];
    text = builtins.readFile ../../config/ops-status/ops-status.sh;
  };

  # `greptilia-docs <worktree>` switches what the docs agent below serves.
  greptilia-docs = pkgs.writeShellApplication {
    name = "greptilia-docs";
    runtimeInputs = with pkgs; [coreutils git gnugrep];
    text = builtins.readFile ../../config/greptilia-docs/greptilia-docs.sh;
  };
  greptilia-docs-serve = pkgs.writeShellApplication {
    name = "greptilia-docs-serve";
    runtimeInputs = with pkgs; [coreutils];
    text = builtins.readFile ../../config/greptilia-docs/serve.sh;
  };
in {
  home.packages = with pkgs; [
    # Takes precedence over the nixpkgs bun from dev.nix
    (lib.hiPrio bun-greptile)
    infisical # Secrets CLI
    postgresql # psql, used by internal/cli/variants.ts
    posthog-cli # Product analytics; custom package in pkgs/
    datadog-pup # `pup`: Datadog traces, metrics, monitors
    tfplan-summary # What a Terraform plan changes, in words
    ops-status # Wizards, logins and PRs for a Captain overview
    tfplan-guard # Stops a wizard's apply when the plan differs from the reviewed plan
    greptile-cli # `greptile review` of local changes; custom package in pkgs/
    pscale # PlanetScale CLI; `pscale auth login` once per machine
    # The pre-commit hook lints staged .github/workflows changes with these
    # (scripts/lint/workflows.sh), so even merges from main need them.
    actionlint
    shellcheck

    # Optional
    goose # Local ClickHouse migrations
    process-compose # `bun run stack`
    stripe-cli # Stripe webhook forwarding for billing work
    cloudflared # Public tunnel to the local llmproxy for Kubernetes sandboxes

    # Kubernetes
    helm-greptile
    helmfile # infra/helm bootstrap (Cilium, Argo CD)
    stern # Multi-pod log tailing
    crane # Inspect and copy container images in remote registries

    # Terraform (infra/terraform)
    terraform-greptile
    terragrunt-greptile

    # AWS / EKS
    eksctl
    aws-iam-authenticator # Legacy EKS kubeconfig auth
    ssm-session-manager-plugin # `aws ssm start-session` into nodes

    greptilia-docs
  ];

  programs.git.settings.user.email = "chunyu@greptile.com";

  home.file = planetscaleSkillFiles;

  # Hosted PlanetScale MCP server; OAuth starts on first tool use.
  programs.mcp.servers.planetscale.url = "https://mcp.pscale.dev/mcp/planetscale";

  # ~/.aws/config is left unmanaged so `aws configure sso` can write profiles
  programs.awscli.enable = true;
  home.sessionVariables.AWS_PAGER = "";

  # aws plugin: completion, `asp` (switch profile), `acp`, `agp`
  programs.zsh.oh-my-zsh.plugins = ["aws"];

  # Complete greptilia-docs with Git worktree names, described by branch.
  programs.zsh.initContent = ''
    _greptilia-docs() {
      local -a items
      local name branch
      items=("main:~/repo/greptilia")
      while IFS=$'\t' read -r name branch; do
        items+=("$name:''${branch//:/\\:}")
      done < <(greptilia-docs --list)
      _describe 'greptilia worktree' items
    }
    compdef _greptilia-docs greptilia-docs
  '';

  programs.zsh.shellAliases = {
    kx = "kubectx";
    kn = "kubens";
  };

  # Show the current kube context/namespace in the prompt
  # (starship's aws module, on by default, shows the active profile/region)
  programs.starship.settings.kubernetes.disabled = false;

  # greptilia's Fumadocs site (docs/content Obsidian vault) on http://localhost:3333.
  # Serves ~/repo/greptilia unless `greptilia-docs <worktree>` picked a Git
  # worktree. The vault is converted once at startup; `greptilia-docs <current>`
  # restarts it to pick up new pages.
  launchd.agents.greptilia-docs = {
    enable = true;
    config = {
      Program = "${greptilia-docs-serve}/bin/greptilia-docs-serve";
      EnvironmentVariables = {
        PATH = "${config.home.profileDirectory}/bin:/usr/bin:/bin";
        PORT = "3333";
      };
      RunAtLoad = true;
      KeepAlive.SuccessfulExit = false;
      ThrottleInterval = 30;
      ProcessType = "Background";
      StandardOutPath = "${config.home.homeDirectory}/Library/Logs/greptilia-docs.log";
      StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/greptilia-docs.log";
    };
  };
}
