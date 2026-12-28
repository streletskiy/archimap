FROM ghcr.io/onthegomap/planetiler:0.12.0@sha256:299c15ae274958c668d5b8fce4c162582becf7c944e7639865dc44006c996e2c AS planetiler
FROM eclipse-temurin:25-jre-alpine@sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89

RUN apk upgrade --no-cache
COPY --from=planetiler /app/ /app/

ENTRYPOINT ["java", "--enable-native-access=ALL-UNNAMED", "-cp", "@/app/jib-classpath-file", "com.onthegomap.planetiler.Main"]
