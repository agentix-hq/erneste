ARG BASE_IMAGE=erneste-base:latest
FROM ${BASE_IMAGE}
ARG FX_PACKAGE="fx-cli"
ENV HOME=/home/agent \
    XDG_CONFIG_HOME=/home/agent/.config
RUN mkdir -p /home/agent/.config/fx \
 && bun add -g "${FX_PACKAGE}" || true
ENTRYPOINT ["fx"]
