FROM debian:trixie-slim

ARG QQ_DEB_URL="https://qqdl.gtimg.cn/qqfile/QQNT/9.9.38/beta/1f13231a/linuxqq_3.2.36-55723_amd64.deb"
ARG QQ_DEB_SHA512="43ff54299eebf3069ccfc4d9f07c40092d842109b3a991f4d967c7613486ab93c76f66b0371fdbee7ec3054cac53a12ae1b64eb9a053d97fe578f91a171b7ddb"

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    DISPLAY=:1 \
    VNC_GEOMETRY=1024x768 \
    VNC_DEPTH=16 \
    QQ_MAX_OLD_SPACE_MB=256 \
    HOME=/home/qq \
    XDG_CONFIG_HOME=/home/qq/.config \
    XDG_DATA_HOME=/home/qq/.local/share \
    XDG_CACHE_HOME=/home/qq/.cache

RUN if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
      sed -i 's|deb.debian.org|mirrors.ustc.edu.cn|g' /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      dbus-x11 \
      fonts-wqy-zenhei \
      openbox \
      procps \
      scrot \
      tigervnc-standalone-server \
      xclip \
      xdotool \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

RUN apt-get update \
    && curl -fsSL "$QQ_DEB_URL" -o /tmp/qq.deb \
    && echo "${QQ_DEB_SHA512}  /tmp/qq.deb" | sha512sum -c - \
    && apt-get install -y --no-install-recommends /tmp/qq.deb \
    && rm -f /tmp/qq.deb \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      at-spi2-core \
      gir1.2-atspi-2.0 \
      libasound2t64 \
      libatk-adaptor \
      python3-gi \
      python3-pyatspi \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 qq \
    && useradd -m -u 1000 -g 1000 -s /bin/bash qq \
    && mkdir -p /home/qq/.config/QQ /home/qq/.local/share /home/qq/.cache /home/qq/.run /tmp/.X11-unix \
    && chown -R qq:qq /home/qq \
    && chmod 700 /home/qq/.run \
    && chmod 1777 /tmp/.X11-unix

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 755 /usr/local/bin/entrypoint.sh

USER qq
WORKDIR /home/qq
EXPOSE 5900

LABEL org.opencontainers.image.title="freewind-linux-qq" \
      org.opencontainers.image.description="Pure official Tencent Linux QQ with minimal Xtigervnc (no bot, no injection)" \
      hostdeck.kind="linux-qq"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
