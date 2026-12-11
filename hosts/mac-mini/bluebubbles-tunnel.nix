# Named Cloudflare tunnel imsg.chunyu.sh -> BlueBubbles Server (localhost:1234).
# A fixed URL for the Android BlueBubbles app; the server's built-in quick
# tunnel gets rate-limited (429) after a reboot.
# Credentials: ~/.cloudflared/<tunnel id>.json from `cloudflared tunnel create bluebubbles`.
{
  config,
  pkgs,
  ...
}: let
  tunnelId = "48ddf4ba-6b1f-4f1a-977f-c6932feb8a91";
  tunnelConfig = pkgs.writeText "bluebubbles-tunnel.yml" ''
    tunnel: ${tunnelId}
    credentials-file: ${config.home.homeDirectory}/.cloudflared/${tunnelId}.json
    ingress:
      - hostname: imsg.chunyu.sh
        service: http://localhost:1234
      - service: http_status:404
  '';
in {
  launchd.agents.bluebubbles-tunnel = {
    enable = true;
    config = {
      ProgramArguments = [
        "${pkgs.cloudflared}/bin/cloudflared"
        "tunnel"
        "--no-autoupdate"
        "--config"
        "${tunnelConfig}"
        "run"
      ];
      RunAtLoad = true;
      KeepAlive = true;
      ThrottleInterval = 30;
      ProcessType = "Background";
      StandardOutPath = "${config.home.homeDirectory}/Library/Logs/bluebubbles-tunnel.log";
      StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/bluebubbles-tunnel.log";
    };
  };
}
