# AI coding agents
{
  config,
  inputs,
  lib,
  osConfig ? null,
  pkgs,
  ...
}: let
  sharedSkills = ../../.agents/skills;
  skillDirectories = lib.filterAttrs (_: type: type == "directory") (builtins.readDir sharedSkills);
  skillFilesFor = parent:
    lib.mapAttrs' (name: _: {
      name = "${parent}/${name}";
      value = {
        source = sharedSkills + "/${name}";
        force = true;
      };
    })
    skillDirectories;
  # Third-party skills pinned as flake inputs; bump with `nix flake update <input>`.
  vendoredSkills = {
    greploop = "${inputs.greptile-skills}/skills/greploop";
  };
  vendoredSkillFilesFor = parent:
    lib.mapAttrs' (name: source: {
      name = "${parent}/${name}";
      value = {
        inherit source;
        force = true;
      };
    })
    vendoredSkills;
  globalSkillFiles =
    skillFilesFor ".agents/skills"
    // skillFilesFor ".claude/skills"
    // vendoredSkillFilesFor ".agents/skills"
    // vendoredSkillFilesFor ".claude/skills";
  mcpServers = import ../mcp-servers.nix {inherit lib pkgs;};
  # Stop hook: a greptilia reply that hands over Terraform/Terragrunt apply commands must come as a wizard script.
  # It also rejects a wizard that applies Terraform outside tf_apply_reviewed. The build fails when its tests fail.
  require-wizard-bin = pkgs.writers.writePython3Bin "require-wizard" {doCheck = false;} (builtins.readFile ../../config/require-wizard/require-wizard.py);
  require-wizard = pkgs.runCommand "require-wizard" {nativeBuildInputs = [pkgs.python3];} ''
    cp ${../../config/require-wizard/require-wizard.py} require-wizard.py
    cp ${../../config/require-wizard/test_require_wizard.py} test_require_wizard.py
    python3 -I test_require_wizard.py ${../../.agents/skills/wizard}/template.sh
    mkdir -p $out/bin
    ln -s ${require-wizard-bin}/bin/require-wizard $out/bin/require-wizard
  '';
  # PreToolUse hook: a Bash command that reads the macOS keychain waits until the agent has told Chun it needs it.
  announce-keychain = pkgs.writers.writePython3Bin "announce-keychain" {doCheck = false;} (builtins.readFile ../../config/announce-keychain/announce-keychain.py);
  # Agent CLIs come from numtide/llm-agents.nix (updated daily, binary cached)
  # rather than nixpkgs. GUI counterparts live in applications.nix.
  llmAgents = inputs.llm-agents.packages.${pkgs.stdenv.hostPlatform.system};
in {
  imports = [./capy.nix];

  home.packages =
    (with llmAgents; [
      crush
      opencode
    ])
    # Not packaged by llm-agents.nix; nixpkgs covers every host platform.
    ++ [pkgs.devin-cli]
    # Puts garmin-mcp-auth on PATH to refresh the Garmin MCP server's tokens.
    ++ [pkgs.garmin-mcp];

  # Keep one repository-owned skill tree for Codex and Claude Code.
  # Codex discovers user skills in ~/.agents/skills. Claude Code receives the
  # same whole-directory links under ~/.claude/skills.
  home.file =
    globalSkillFiles
    // lib.optionalAttrs (!pkgs.stdenv.hostPlatform.isDarwin) {
      "${config.home.homeDirectory}/.claude/settings.json".force = true;
    };

  # Migrate the previous recursive installation, whose skill directories were
  # real directories containing per-file links. Later activations see the new
  # directory links and leave them alone.
  home.activation.migrateCodexSkills = lib.hm.dag.entryBetween ["linkGeneration"] ["writeBoundary"] ''
    for rootAndBackup in \
      ${lib.escapeShellArg "${config.home.homeDirectory}/.agents/skills:${config.xdg.stateHome}/home-manager/skill-migration/agents"} \
      ${lib.escapeShellArg "${config.home.homeDirectory}/.claude/skills:${config.xdg.stateHome}/home-manager/skill-migration/claude"}; do
      skillsRoot="''${rootAndBackup%%:*}"
      backupRoot="''${rootAndBackup#*:}"

      for skill in ${lib.escapeShellArgs (builtins.attrNames skillDirectories)}; do
        skillPath=$skillsRoot/$skill
        if [[ -d "$skillPath" && ! -L "$skillPath" ]]; then
          backupPath=$backupRoot/$skill
          if [[ -e "$backupPath" ]]; then
            errorEcho "Cannot migrate $skillPath: backup already exists at $backupPath"
            exit 1
          fi

          run mkdir -p -- "$backupRoot"
          run mv -- "$skillPath" "$backupPath"
        fi
      done
    done
  '';

  # Define MCP servers once and transform them for each supported client.
  programs.mcp = {
    enable = true;
    servers = mcpServers;
  };

  programs.codex = {
    enable = true;
    package = llmAgents.codex;
    enableMcpIntegration = osConfig == null;

    settings = lib.mkIf (osConfig == null) {
      projects = {
        "/home/chun/dotnix".trust_level = "trusted";
        "/home/chun/repo/jkeart".trust_level = "trusted";
      };
    };
  };

  programs.claude-code = {
    enable = true;
    package = llmAgents.claude-code;
    enableMcpIntegration = true;
    # Greptile's Cobra router (macOS) writes its env block into settings.json
    # at start and crash-loops when the file is a read-only store symlink.
    mutableSettings = pkgs.stdenv.hostPlatform.isDarwin;
    settings.theme = "dark";
    settings.hooks.Stop = [
      {
        hooks = [
          {
            type = "command";
            command = "${require-wizard}/bin/require-wizard";
          }
        ];
      }
    ];
    settings.hooks.PreToolUse = [
      {
        matcher = "Bash";
        hooks = [
          {
            type = "command";
            command = "${announce-keychain}/bin/announce-keychain";
          }
        ];
      }
    ];
    # Slack comes from the claude.ai Slack connector, not a server here. A
    # direct mcp.slack.com entry (2d41d85) dropped right after connecting
    # whenever Claude Code ran through the Agent SDK (T3 Code, Paseo).
  };
}
