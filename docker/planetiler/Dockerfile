# syntax=docker/dockerfile:1.7

FROM ghcr.io/onthegomap/planetiler:0.11.2@sha256:8700aa6806247a3272fca820f99559ff3ec8b313bb54192edad9565c9880b3cc AS planetiler
FROM eclipse-temurin:25-jre-noble@sha256:e1f573688f5faf6da5726c0edc3a52bfd8b160f512532ba3aa5a37a79d5c9ffb

RUN apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*
COPY --from=planetiler /app/ /app/

# Replace the Parquet jar that embeds Jackson, keeping its classpath entry aligned.
ADD --chmod=0644 --checksum=sha256:dc20428b547c6376ae7dfa20c30a62c326b7e4ed4915ba5370ae7d7b0859408d \
    https://repo.maven.apache.org/maven2/org/apache/parquet/parquet-jackson/1.18.2/parquet-jackson-1.18.2.jar /app/libs/parquet-jackson-1.18.2.jar
RUN rm /app/libs/parquet-jackson-1.18.1.jar \
    && sed -i 's/parquet-jackson-1\.18\.1\.jar/parquet-jackson-1.18.2.jar/g' /app/jib-classpath-file

ENTRYPOINT ["java", "--enable-native-access=ALL-UNNAMED", "-cp", "@/app/jib-classpath-file", "com.onthegomap.planetiler.Main"]
