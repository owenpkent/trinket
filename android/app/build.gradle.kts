import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

// The app is the built site, carried inside the package: `npm run build` writes
// it to dist/, and it is copied from there into the app's assets as www/.
val site = rootDir.resolve("../dist")
val web = layout.buildDirectory.dir("generated/web")

// One version for the site, the desktop window and this app: package.json's.
val release = (JsonSlurper().parse(rootDir.resolve("../package.json")) as Map<*, *>)["version"] as String
val (major, minor, patch) = release.split(".").map { it.toInt() }
// Google Play takes each number once. `-Pupload=1` sends the same version again.
val upload = (findProperty("upload") as String?)?.toInt() ?: 0

// The key that signs what is uploaded is nobody's to keep in a repository. It
// is named by the environment, and without it a release is left unsigned.
val keystore: String? = System.getenv("TRINKET_KEYSTORE")

android {
    namespace = "studio.ok.trinket"
    compileSdk = 36

    defaultConfig {
        applicationId = "studio.ok.trinket"
        minSdk = 29
        targetSdk = 36
        versionCode = major * 1_000_000 + minor * 10_000 + patch * 100 + upload
        versionName = release
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    signingConfigs {
        if (keystore != null) {
            create("upload") {
                storeFile = file(keystore)
                storePassword = System.getenv("TRINKET_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("TRINKET_KEY_ALIAS")
                keyPassword = System.getenv("TRINKET_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // There is one small class, and nothing to shrink.
            isMinifyEnabled = false
            if (keystore != null) signingConfig = signingConfigs.getByName("upload")
        }
    }

    sourceSets["main"].assets.srcDir(web)

    lint {
        abortOnError = true
    }
}

val syncWeb = tasks.register<Sync>("syncWeb") {
    from(site) { into("www") }
    into(web)
    doFirst {
        if (!site.resolve("index.html").exists()) {
            throw GradleException("There is no built site in dist/. Run `npm run build` first.")
        }
    }
}

tasks.named("preBuild") { dependsOn(syncWeb) }

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
}
