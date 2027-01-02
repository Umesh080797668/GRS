package lk.gov.grs.mobile

import android.annotation.SuppressLint
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.view.WindowManager
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.security.MessageDigest

class MainActivity : FlutterActivity() {
    companion object {
        private const val CHANNEL = "lk.gov.grs/updater"
        private const val SECURITY_CHANNEL = "lk.gov.grs/security"
        private const val DIAGNOSTICS_CHANNEL = "lk.gov.grs/diagnostics"
    }

    private var voiceInput: VoiceInput? = null

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        voiceInput?.dispose()
        voiceInput = null
        super.cleanUpFlutterEngine(flutterEngine)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        voiceInput = VoiceInput(this, flutterEngine.dartExecutor.binaryMessenger)

        // One-shot GPS fix for back-check selection (Decision D15). Platform LocationManager: no new dependency.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "grs/location")
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "currentFix" -> currentFix(result)
                        else -> result.notImplemented()
                    }
                }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "grs/reminders")
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "set" -> {
                            RevisitReminders.set(
                                    applicationContext,
                                    call.argument<List<Map<String, Any?>>>("reminders")
                                            ?: emptyList()
                            )
                            result.success(true)
                        }
                        else -> result.notImplemented()
                    }
                }

        // Free storage and battery for device fleet health. Neither needs a permission.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "grs/device")
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "status" -> result.success(deviceStatus())
                        else -> result.notImplemented()
                    }
                }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SECURITY_CHANNEL)
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "enableSecureScreen" -> {
                            window.setFlags(
                                    WindowManager.LayoutParams.FLAG_SECURE,
                                    WindowManager.LayoutParams.FLAG_SECURE
                            )
                            result.success(true)
                        }
                        "disableSecureScreen" -> {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                            result.success(true)
                        }
                        else -> result.notImplemented()
                    }
                }
        // Why earlier processes of this app ended (ANR / crash). Imported into the scrubbed local diagnostics log.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, DIAGNOSTICS_CHANNEL)
                .setMethodCallHandler { call, result ->
                    when (call.method) {
                        "exitReasons" -> result.success(recentExitReasons())
                        else -> result.notImplemented()
                    }
                }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler {
                call,
                result ->
            when (call.method) {
                "installApk" -> {
                    val filePath = call.argument<String>("filePath")
                    if (filePath == null) {
                        result.error("INVALID_PATH", "File path cannot be null", null)
                        return@setMethodCallHandler
                    }
                    val file = File(filePath)
                    if (!file.exists()) {
                        result.error("FILE_NOT_FOUND", "APK file does not exist at $filePath", null)
                        return@setMethodCallHandler
                    }

                    if (!verifyApkCertificate(file)) {
                        result.error(
                                "SIGNATURE_VERIFICATION_FAILED",
                                "APK signing certificate does not match the installed application certificate.",
                                null
                        )
                        return@setMethodCallHandler
                    }

                    try {
                        val intent =
                                Intent(Intent.ACTION_VIEW).apply {
                                    val apkUri: Uri =
                                            FileProvider.getUriForFile(
                                                    context,
                                                    "${context.packageName}.fileProvider",
                                                    file
                                            )
                                    setDataAndType(
                                            apkUri,
                                            "application/vnd.android.package-archive"
                                    )
                                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                        context.startActivity(intent)
                        result.success(true)
                    } catch (e: Exception) {
                        result.error(
                                "INSTALL_ERROR",
                                e.localizedMessage ?: "Installation failed",
                                e.message
                        )
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun deviceStatus(): Map<String, Int?> {
        val storage =
                try {
                    (StatFs(filesDir.path).availableBytes / (1024 * 1024)).toInt()
                } catch (e: Exception) {
                    null
                }
        val battery =
                (getSystemService(Context.BATTERY_SERVICE) as? BatteryManager)
                        ?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                        ?.takeIf { it in 0..100 }
        return mapOf("freeStorageMb" to storage, "batteryPercent" to battery)
    }

    /** Replies once with a fix, or null after 15 s or on any problem. Dart checks the permission first. */
    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    private fun currentFix(result: MethodChannel.Result) {
        val manager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val handler = Handler(Looper.getMainLooper())
        var done = false
        var listener: LocationListener? = null
        fun finish(location: Location?) {
            if (done) return
            done = true
            handler.removeCallbacksAndMessages(null)
            listener?.let { manager.removeUpdates(it) }
            result.success(
                    location?.let {
                        mapOf(
                                "latitude" to it.latitude,
                                "longitude" to it.longitude,
                                "accuracy_m" to if (it.hasAccuracy()) it.accuracy.toDouble() else null,
                                "is_mock" to
                                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) it.isMock
                                        else it.isFromMockProvider
                        )
                    }
            )
        }
        try {
            // GPS works offline; fall back to the network provider if GPS is switched off.
            val provider =
                    listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
                            .firstOrNull { manager.isProviderEnabled(it) }
                            ?: return finish(null)
            listener =
                    object : LocationListener {
                        override fun onLocationChanged(location: Location) = finish(location)
                        override fun onProviderEnabled(provider: String) {}
                        override fun onProviderDisabled(provider: String) = finish(null)
                        override fun onStatusChanged(p: String?, status: Int, extras: Bundle?) {}
                    }
            handler.postDelayed({ finish(null) }, 15_000)
            manager.requestSingleUpdate(provider, listener!!, Looper.getMainLooper())
        } catch (e: Exception) {
            finish(null)
        }
    }

    /** Android 11+ keeps a short history of process exits. Returns only ANRs and crashes, newest first. */
    private fun recentExitReasons(): List<Map<String, Any?>> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return emptyList()
        return try {
            val am =
                    getSystemService(android.content.Context.ACTIVITY_SERVICE) as
                            android.app.ActivityManager
            am.getHistoricalProcessExitReasons(packageName, 0, 10).mapNotNull { info ->
                val name =
                        when (info.reason) {
                            ApplicationExitInfo.REASON_ANR -> "anr"
                            ApplicationExitInfo.REASON_CRASH -> "crash"
                            ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash_native"
                            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE ->
                                    "initialization_failure"
                            else -> null
                        }
                if (name == null) {
                    null
                } else {
                    mapOf(
                            "reason" to name,
                            "timestamp" to info.timestamp,
                            "description" to info.description
                    )
                }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    @Suppress("DEPRECATION")
    private fun verifyApkCertificate(apkFile: File): Boolean {
        try {
            val pm = context.packageManager

            // 1. Get current installed app's signatures (API 29+ supports signingInfo)
            val pkgInfo =
                    pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            val currentSignatures: Array<Signature>? =
                    pkgInfo.signingInfo?.apkContentsSigners ?: pkgInfo.signatures

            if (currentSignatures.isNullOrEmpty()) {
                return false
            }

            // 2. Get archive's signatures
            val archiveInfo =
                    pm.getPackageArchiveInfo(
                            apkFile.absolutePath,
                            PackageManager.GET_SIGNING_CERTIFICATES
                    )
                            ?: return false

            archiveInfo.applicationInfo?.sourceDir = apkFile.absolutePath
            archiveInfo.applicationInfo?.publicSourceDir = apkFile.absolutePath

            var archiveSignatures: Array<Signature>? =
                    archiveInfo.signingInfo?.apkContentsSigners ?: archiveInfo.signatures

            if (archiveSignatures.isNullOrEmpty()) {
                val fallbackArchive =
                        pm.getPackageArchiveInfo(
                                apkFile.absolutePath,
                                PackageManager.GET_SIGNATURES
                        )
                archiveSignatures = fallbackArchive?.signatures
            }

            if (archiveSignatures.isNullOrEmpty()) {
                return false
            }

            val md = MessageDigest.getInstance("SHA-256")
            val currentHashes =
                    currentSignatures
                            .map { sig ->
                                md.reset()
                                md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
                            }
                            .toSet()

            val archiveHashes =
                    archiveSignatures
                            .map { sig ->
                                md.reset()
                                md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
                            }
                            .toSet()

            return currentHashes == archiveHashes
        } catch (e: Exception) {
            return false
        }
    }
}
