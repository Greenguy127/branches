# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

FROM eclipse-temurin:17-jdk-jammy AS android
RUN apt-get update \
  && apt-get install -y --no-install-recommends unzip curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /tmp/sdk
RUN curl -fsSL -o build-tools.zip https://dl.google.com/android/repository/build-tools_r34-linux.zip \
  && unzip -q build-tools.zip \
  && rm build-tools.zip \
  && curl -fsSL -o platform.zip https://dl.google.com/android/repository/platform-34-ext7_r03.zip \
  && unzip -q platform.zip \
  && rm platform.zip
COPY android /opt/branches/android
RUN set -eux; \
  ANDROID_JAR="$(find /tmp/sdk -name android.jar -type f | head -n 1)"; \
  BT="$(dirname "$(find /tmp/sdk -type f -name aapt2 | head -n 1)")"; \
  mkdir -p /tmp/classes /opt/branches/tools; \
  javac --release 8 -Xlint:-options -classpath "$ANDROID_JAR" -d /tmp/classes /opt/branches/android/*.java; \
  "$BT/d8" --min-api 21 --lib "$ANDROID_JAR" --output /opt/branches/tools /tmp/classes/app/branches/viewer/*.class; \
  cp "$ANDROID_JAR" /opt/branches/android.jar; \
  cp "$BT/aapt2" "$BT/aapt" "$BT/zipalign" "$BT/apksigner" "$BT/lib/apksigner.jar" /opt/branches/tools/; \
  mkdir -p /opt/branches/tools/lib64; \
  cp "$BT/lib64/libc++.so" /opt/branches/tools/lib64/; \
  cp /opt/branches/android/ic_launcher.png /opt/branches/ic_launcher.png; \
  chmod 755 /opt/branches/tools/aapt2 /opt/branches/tools/aapt /opt/branches/tools/zipalign /opt/branches/tools/apksigner

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-17-jre-headless zip unzip bash ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 10001 branches
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=web /src/dist ./dist
COPY server ./server
COPY --from=android /opt/branches/tools /opt/branches/tools
COPY --from=android /opt/branches/android.jar /opt/branches/android.jar
COPY --from=android /opt/branches/ic_launcher.png /opt/branches/ic_launcher.png
ENV ANDROID_BUILD_TOOLS=/opt/branches/tools \
    ANDROID_JAR=/opt/branches/android.jar \
    BRANCHES_CLASSES_DEX=/opt/branches/tools/classes.dex \
    BRANCHES_ICON=/opt/branches/ic_launcher.png \
    BRANCHES_KEYSTORE=/opt/branches/debug.keystore \
    BRANCHES_KEY_ALIAS=branches \
    BRANCHES_KEYSTORE_PASS=android \
    BRANCHES_KEY_PASS=android \
    NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=160 \
    PORT=10000
RUN keytool -genkeypair -keystore /opt/branches/debug.keystore \
      -storepass android -keypass android -alias branches \
      -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Branches Debug, OU=Branches, O=Branches, L=NA, ST=NA, C=US" \
  && chown -R branches:branches /app /opt/branches \
  && chmod 644 /opt/branches/debug.keystore /opt/branches/android.jar /opt/branches/ic_launcher.png
USER branches
RUN node server/smoke-apk.mjs
EXPOSE 10000
CMD ["node", "server/index.mjs"]
