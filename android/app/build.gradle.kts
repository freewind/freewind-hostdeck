import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePropsFile = file("/Users/peng.li/.agents/skills/android/assets/android-keystore.properties")

val gitSha: String = try {
    val proc = ProcessBuilder("git", "rev-parse", "--short", "HEAD")
        .directory(rootProject.projectDir.parentFile)
        .redirectErrorStream(true)
        .start()
    val output = proc.inputStream.bufferedReader().readText().trim()
    if (proc.waitFor() == 0 && output.matches(Regex("^[0-9a-f]{7,12}$"))) output else "nogit"
} catch (_: Exception) {
    "nogit"
}

android {
    namespace = "com.freewind.hostdeck"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.freewind.hostdeck.agent"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "0.1.0"
        buildConfigField("String", "GIT_SHA", "\"$gitSha\"")
        buildConfigField("long", "BUILT_AT", "${System.currentTimeMillis()}L")
    }

    buildFeatures {
        aidl = true
        buildConfig = true
    }

    packaging {
        jniLibs {
            // 确保 libfreewind_fs_index.so 安装时释放到 nativeLibraryDir，满足 Android 10+ W^X 可执行要求。
            useLegacyPackaging = true
        }
    }

    signingConfigs {
        create("release") {
            if (!keystorePropsFile.exists()) {
                throw GradleException("缺少签名配置文件：${keystorePropsFile.path}")
            }
            val props = Properties().apply {
                keystorePropsFile.inputStream().use { load(it) }
            }
            storeFile = file(props.getProperty("storeFile"))
            storePassword = props.getProperty("storePassword")
            keyAlias = props.getProperty("keyAlias")
            keyPassword = props.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")

    // Shizuku SDK：免 Root 手机可通过无线调试获得 UID 2000 (shell) 持久化能力
    implementation("dev.rikka.shizuku:api:13.1.5")
    implementation("dev.rikka.shizuku:provider:13.1.5")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
