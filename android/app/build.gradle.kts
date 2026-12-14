plugins {
    id("com.android.application")
}

// CI passes the run number so each APK can be installed over the previous one.
val buildNumber = (System.getenv("LIGHTPAD_BUILD_NUMBER") ?: "1").toInt()

android {
    namespace = "io.github.loltonicxd.lightpad"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.loltonicxd.lightpad"
        minSdk = 24
        targetSdk = 35
        versionCode = buildNumber
        versionName = "0.2.$buildNumber"
    }

    signingConfigs {
        create("release") {
            // A private key can come from CI secrets (see android/README.md).
            // Without them, the shared dev key in the repo is used, so every
            // build has the same signature and installs over the previous one.
            val keystore = System.getenv("LIGHTPAD_KEYSTORE_FILE")
            if (keystore != null && file(keystore).exists()) {
                storeFile = file(keystore)
                storePassword = System.getenv("LIGHTPAD_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("LIGHTPAD_KEY_ALIAS")
                keyPassword = System.getenv("LIGHTPAD_KEY_PASSWORD")
            } else {
                storeFile = file("lightpad-debug.jks")
                storePassword = "lightpad"
                keyAlias = "lightpad"
                keyPassword = "lightpad"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
