package `in`.formmitra.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs

class MainActivity : Activity() {

    companion object {
        private const val FORMMITRA_URL = "https://docmitra1.vercel.app/"
        private val TRUSTED_APP_HOSTS = setOf("docmitra1.vercel.app", "form-mitra-three.vercel.app")
        private const val DEFAULT_PORTAL_URL = "https://myaadhaar.uidai.gov.in/"
        private const val FILE_CHOOSER_REQ = 4101
    }

    private lateinit var formWebView: WebView
    private lateinit var portalWebView: WebView
    private lateinit var portalContainer: FrameLayout
    private lateinit var urlInput: EditText
    private lateinit var floatingBtn: TextView
    private lateinit var tabFormBtn: TextView
    private lateinit var tabPortalBtn: TextView
    private lateinit var sheetScrim: FrameLayout
    private lateinit var sheetStatusText: TextView
    private lateinit var sheetSummaryText: TextView
    private lateinit var sheetReplaceCheck: CheckBox
    private lateinit var sheetUndoBtn: Button
    private lateinit var chipsContainer: LinearLayout

    private var activeTab = 0 // 0 = FormMitra, 1 = Portal Browser
    @Volatile
    private var profileJson: String = "{}"
    @Volatile
    private var pendingAutoFillAfterLoad = false
    @Volatile
    private var pendingReplaceExisting = false
    @Volatile
    private var trustedAppOriginActive = false
    private var formPageReady = false
    private var portalLoadedOnce = false

    private fun isTrustedAppUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            uri.scheme?.equals("https", ignoreCase = true) == true &&
                uri.host?.lowercase() in TRUSTED_APP_HOSTS
        } catch (_: Exception) {
            false
        }
    }

    private fun isSafeHttpUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val scheme = Uri.parse(url).scheme?.lowercase()
            scheme == "https" || scheme == "http"
        } catch (_: Exception) {
            false
        }
    }
    private val pendingSharedUris = mutableListOf<Uri>()

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null

    private val quickPortals = listOf(
        "myAadhaar" to "https://myaadhaar.uidai.gov.in/",
        "SSC" to "https://ssc.gov.in/",
        "Parivahan" to "https://parivahan.gov.in/",
        "PAN NSDL" to "https://www.onlineservices.nsdl.com/paam/endUserRegisterContact.html",
        "Ayushman" to "https://beneficiary.nha.gov.in/",
        "Voter" to "https://voters.eci.gov.in/",
        "Passport" to "https://www.passportindia.gov.in/"
    )

    private val fieldChips = listOf(
        "name" to "Full Name",
        "fatherName" to "Father Name",
        "husbandName" to "Husband Name",
        "dob" to "DOB",
        "gender" to "Gender",
        "aadhaarNumber" to "Aadhaar No.",
        "panNumber" to "PAN No.",
        "passportNumber" to "Passport No.",
        "mobile" to "Mobile",
        "email" to "Email",
        "pincode" to "Pincode",
        "district" to "District",
        "state" to "State",
        "fullAddress" to "Address"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(buildRootLayout())
        collectShareIntentUris(intent)
        formWebView.loadUrl(FORMMITRA_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        collectShareIntentUris(intent)
        if (formPageReady && pendingSharedUris.isNotEmpty()) {
            flushSharedUrisToWeb()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (sheetScrim.visibility == View.VISIBLE) {
            sheetScrim.visibility = View.GONE
            return
        }
        val activeView = if (activeTab == 0) formWebView else portalWebView
        if (activeView.canGoBack()) {
            activeView.goBack()
            return
        }
        if (activeTab == 1) {
            switchTab(0)
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_CHOOSER_REQ) return
        val callback = fileUploadCallback
        fileUploadCallback = null
        val camUri = pendingCameraUri
        pendingCameraUri = null
        if (callback == null) return

        if (resultCode != RESULT_OK) {
            callback.onReceiveValue(null)
            return
        }

        val results = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { results.add(it) }
            }
        } else if (data?.data != null) {
            results.add(data.data!!)
        } else if (camUri != null) {
            results.add(camUri)
        }
        callback.onReceiveValue(if (results.isEmpty()) null else results.toTypedArray())
    }

    private fun dp(v: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics
    ).toInt()

    private fun roundedBg(fillColor: Int, radiusDp: Int, strokeColor: Int = Color.TRANSPARENT, strokeDp: Int = 0): GradientDrawable {
        return GradientDrawable().apply {
            setColor(fillColor)
            cornerRadius = dp(radiusDp).toFloat()
            if (strokeDp > 0) setStroke(dp(strokeDp), strokeColor)
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    private fun buildRootLayout(): View {
        val root = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#F8FAFC"))
        }

        val mainColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        val contentStack = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        // --- TAB 0: FormMitra Workspace WebView ---
        formWebView = createConfiguredWebView(isPortal = false)
        formWebView.addJavascriptInterface(AppBridge(), "FormMitraAndroid")
        contentStack.addView(
            formWebView,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )

        // --- TAB 1: Portal Browser Container ---
        portalContainer = FrameLayout(this).apply {
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        val portalColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        // URL Bar
        val urlBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.WHITE)
            setPadding(dp(8), dp(6), dp(8), dp(6))
        }

        val backBtn = TextView(this).apply {
            text = "‹"
            textSize = 20f
            setTextColor(Color.parseColor("#0F172A"))
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(4), dp(10), dp(4))
            setOnClickListener {
                if (portalWebView.canGoBack()) portalWebView.goBack() else switchTab(0)
            }
        }

        urlInput = EditText(this).apply {
            hint = "Enter govt portal URL (https://...)"
            setText(DEFAULT_PORTAL_URL)
            textSize = 13f
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            setTextColor(Color.parseColor("#0F172A"))
            setHintTextColor(Color.parseColor("#94A3B8"))
            background = roundedBg(Color.parseColor("#F1F5F9"), 10)
            setPadding(dp(10), dp(7), dp(10), dp(7))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                setMargins(dp(4), 0, dp(6), 0)
            }
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                    navigatePortal(text.toString())
                    hideKeyboard(this)
                    true
                } else false
            }
        }

        val goBtn = TextView(this).apply {
            text = "Go"
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            background = roundedBg(Color.parseColor("#0F172A"), 10)
            setPadding(dp(12), dp(7), dp(12), dp(7))
            setOnClickListener {
                navigatePortal(urlInput.text.toString())
                hideKeyboard(urlInput)
            }
        }

        urlBar.addView(backBtn)
        urlBar.addView(urlInput)
        urlBar.addView(goBtn)
        portalColumn.addView(urlBar)

        // Quick CSC Portal Chips Strip
        val portalChipsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(8), dp(2), dp(8), dp(6))
        }
        for ((label, url) in quickPortals) {
            val chip = TextView(this).apply {
                text = label
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#1E293B"))
                background = roundedBg(Color.parseColor("#F8FAFC"), 14, Color.parseColor("#E2E8F0"), 1)
                setPadding(dp(10), dp(5), dp(10), dp(5))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { rightMargin = dp(6) }
                setOnClickListener { navigatePortal(url) }
            }
            portalChipsRow.addView(chip)
        }
        val portalChipsScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(Color.WHITE)
            addView(portalChipsRow)
        }
        portalColumn.addView(portalChipsScroll)

        val divider = View(this).apply {
            setBackgroundColor(Color.parseColor("#E2E8F0"))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
        }
        portalColumn.addView(divider)

        portalWebView = createConfiguredWebView(isPortal = true)
        portalWebView.addJavascriptInterface(PortalBridge(), "__fmAndroidPortal")
        portalColumn.addView(
            portalWebView,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        )

        portalContainer.addView(portalColumn)

        // Draggable Floating "FM" Button inside Portal Browser (zero SYSTEM_ALERT_WINDOW)
        floatingBtn = TextView(this).apply {
            text = "FM"
            textSize = 14f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#0F172A"), Color.parseColor("#0284C7"))
            ).apply {
                shape = GradientDrawable.OVAL
                setStroke(dp(2), Color.parseColor("#FFFFFF"))
            }
            elevation = dp(8).toFloat()
            layoutParams = FrameLayout.LayoutParams(dp(52), dp(52)).apply {
                gravity = Gravity.BOTTOM or Gravity.END
                rightMargin = dp(16)
                bottomMargin = dp(18)
            }
        }
        installDragOrClick(floatingBtn) { openFloatingAssistantSheet() }
        portalContainer.addView(floatingBtn)

        contentStack.addView(portalContainer)
        mainColumn.addView(contentStack)

        // --- Bottom Tab Bar ---
        val topNavBorder = View(this).apply {
            setBackgroundColor(Color.parseColor("#E2E8F0"))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
        }
        mainColumn.addView(topNavBorder)

        val navBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Color.WHITE)
            setPadding(dp(8), dp(6), dp(8), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(52)
            )
        }

        tabFormBtn = TextView(this).apply {
            text = "FormMitra"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply {
                rightMargin = dp(4)
            }
            setOnClickListener { switchTab(0) }
        }

        tabPortalBtn = TextView(this).apply {
            text = "Portal Browser"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply {
                leftMargin = dp(4)
            }
            setOnClickListener { switchTab(1) }
        }

        navBar.addView(tabFormBtn)
        navBar.addView(tabPortalBtn)
        mainColumn.addView(navBar)
        root.addView(mainColumn)

        // --- Floating FM Autofill Sheet Overlay ---
        sheetScrim = buildAutofillSheetOverlay()
        root.addView(sheetScrim)

        updateTabStyles()
        return root
    }

    private fun buildAutofillSheetOverlay(): FrameLayout {
        val scrim = FrameLayout(this).apply {
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#660F172A"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setOnClickListener { visibility = View.GONE }
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBg(Color.WHITE, 20)
            setPadding(dp(16), dp(16), dp(16), dp(16))
            elevation = dp(12).toFloat()
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                gravity = Gravity.BOTTOM
                setMargins(dp(12), dp(24), dp(12), dp(64))
            }
        }

        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "FormMitra Assistant"
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#0F172A"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val closeBtn = TextView(this).apply {
            text = "Close"
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#64748B"))
            setPadding(dp(8), dp(4), dp(4), dp(4))
            setOnClickListener { scrim.visibility = View.GONE }
        }
        headerRow.addView(title)
        headerRow.addView(closeBtn)
        card.addView(headerRow)

        sheetSummaryText = TextView(this).apply {
            textSize = 12f
            setTextColor(Color.parseColor("#475569"))
            setPadding(0, dp(4), 0, dp(8))
        }
        card.addView(sheetSummaryText)

        sheetReplaceCheck = CheckBox(this).apply {
            text = "Overwrite already-filled portal fields"
            textSize = 12f
            setTextColor(Color.parseColor("#334155"))
            isChecked = false
        }
        card.addView(sheetReplaceCheck)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(8), 0, dp(4))
        }

        val fillBtn = Button(this).apply {
            text = "1-Click Fill Form"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            isAllCaps = false
            background = roundedBg(Color.parseColor("#059669"), 12)
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { rightMargin = dp(6) }
            setOnClickListener { triggerPortalFill(sheetReplaceCheck.isChecked) }
        }

        sheetUndoBtn = Button(this).apply {
            text = "Undo"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#1E293B"))
            isAllCaps = false
            background = roundedBg(Color.parseColor("#F1F5F9"), 12, Color.parseColor("#CBD5E1"), 1)
            layoutParams = LinearLayout.LayoutParams(dp(84), dp(42))
            setOnClickListener { triggerPortalUndo() }
        }

        btnRow.addView(fillBtn)
        btnRow.addView(sheetUndoBtn)
        card.addView(btnRow)

        sheetStatusText = TextView(this).apply {
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#0284C7"))
            visibility = View.GONE
            setPadding(0, dp(4), 0, dp(4))
        }
        card.addView(sheetStatusText)

        val chipsLabel = TextView(this).apply {
            text = "Tap any field below to copy:"
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#64748B"))
            setPadding(0, dp(8), 0, dp(4))
        }
        card.addView(chipsLabel)

        chipsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val chipsScroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(180)
            )
            addView(chipsContainer)
        }
        card.addView(chipsScroll)

        scrim.addView(card)
        return scrim
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun installDragOrClick(view: View, onClick: () -> Unit) {
        var dX = 0f
        var dY = 0f
        var downRawX = 0f
        var downRawY = 0f
        view.setOnTouchListener { v, event ->
            val parent = v.parent as? View ?: return@setOnTouchListener false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    dX = v.x - event.rawX
                    dY = v.y - event.rawY
                    downRawX = event.rawX
                    downRawY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val maxX = (parent.width - v.width - dp(8)).coerceAtLeast(dp(8)).toFloat()
                    val maxY = (parent.height - v.height - dp(8)).coerceAtLeast(dp(8)).toFloat()
                    v.x = (event.rawX + dX).coerceIn(dp(8).toFloat(), maxX)
                    v.y = (event.rawY + dY).coerceIn(dp(8).toFloat(), maxY)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (abs(event.rawX - downRawX) < dp(8) && abs(event.rawY - downRawY) < dp(8)) {
                        onClick()
                    }
                    true
                }
                else -> false
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(isPortal: Boolean): WebView {
        return WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = !isPortal
                setSupportMultipleWindows(true)
                javaScriptCanOpenWindowsAutomatically = true
                loadWithOverviewMode = true
                useWideViewPort = true
                builtInZoomControls = isPortal
                displayZoomControls = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    if (!isPortal) {
                        trustedAppOriginActive = isTrustedAppUrl(url)
                    }
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString() ?: return false
                    if (url.startsWith("http://") || url.startsWith("https://")) {
                        if (!isPortal && !isTrustedAppUrl(url)) {
                            navigatePortal(url)
                            return true
                        }
                        return false
                    }
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        true
                    } catch (_: Exception) {
                        true
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (!isPortal) {
                        trustedAppOriginActive = isTrustedAppUrl(url)
                        formPageReady = trustedAppOriginActive
                        if (trustedAppOriginActive && pendingSharedUris.isNotEmpty()) {
                            flushSharedUrisToWeb()
                        }
                    } else {
                        if (!url.isNullOrBlank()) urlInput.setText(url)
                        if (pendingAutoFillAfterLoad) {
                            pendingAutoFillAfterLoad = false
                            val replace = pendingReplaceExisting
                            pendingReplaceExisting = false
                            triggerPortalFill(replace)
                        }
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onCreateWindow(
                    view: WebView?,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: android.os.Message?
                ): Boolean {
                    val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                    val temp = WebView(this@MainActivity)
                    temp.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(v: WebView?, req: WebResourceRequest?): Boolean {
                            val target = req?.url?.toString()
                            if (!target.isNullOrBlank()) navigatePortal(target)
                            return true
                        }
                    }
                    transport.webView = temp
                    resultMsg.sendToTarget()
                    return true
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = filePathCallback
                    openFileOrCameraPicker(fileChooserParams)
                    return true
                }
            }

            setDownloadListener { url, _, contentDisposition, mimeType, _ ->
                if (url.startsWith("blob:") || url.startsWith("data:")) {
                    handleDataOrBlobDownload(url, contentDisposition, mimeType)
                } else {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: Exception) {
                        Toast.makeText(this@MainActivity, "Cannot open download link", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    private fun openFileOrCameraPicker(params: WebChromeClient.FileChooserParams?) {
        val acceptTypes = params?.acceptTypes?.filter { it.isNotBlank() } ?: emptyList()
        val isCapture = params?.isCaptureEnabled == true
        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (acceptTypes.any { it.contains("pdf") } && acceptTypes.any { it.contains("image") }) {
                "*/*"
            } else if (acceptTypes.size == 1) {
                acceptTypes[0]
            } else {
                "*/*"
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT && acceptTypes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
            }
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        }

        val camIntent = createCameraCaptureIntent()
        if (isCapture && camIntent != null) {
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(camIntent, FILE_CHOOSER_REQ)
                return
            } catch (_: Exception) {
                pendingCameraUri = null
            }
        }

        val chooser = Intent.createChooser(contentIntent, "Select customer documents").apply {
            if (camIntent != null) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camIntent))
            }
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(chooser, FILE_CHOOSER_REQ)
        } catch (_: Exception) {
            fileUploadCallback?.onReceiveValue(null)
            fileUploadCallback = null
        }
    }

    private fun createCameraCaptureIntent(): Intent? {
        return try {
            val file = File(cacheDir, "cam_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "${packageName}.files", file)
            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            pendingCameraUri = uri
            intent
        } catch (_: Exception) {
            null
        }
    }

    private fun switchTab(tab: Int) {
        activeTab = tab
        if (tab == 0) {
            formWebView.visibility = View.VISIBLE
            portalContainer.visibility = View.GONE
            sheetScrim.visibility = View.GONE
        } else {
            formWebView.visibility = View.GONE
            portalContainer.visibility = View.VISIBLE
            if (!portalLoadedOnce) {
                portalLoadedOnce = true
                portalWebView.loadUrl(DEFAULT_PORTAL_URL)
            }
        }
        updateTabStyles()
    }

    private fun updateTabStyles() {
        val activeBg = roundedBg(Color.parseColor("#0F172A"), 12)
        val inactiveBg = roundedBg(Color.parseColor("#F1F5F9"), 12)
        if (activeTab == 0) {
            tabFormBtn.background = activeBg
            tabFormBtn.setTextColor(Color.WHITE)
            tabPortalBtn.background = inactiveBg
            tabPortalBtn.setTextColor(Color.parseColor("#334155"))
        } else {
            tabPortalBtn.background = activeBg
            tabPortalBtn.setTextColor(Color.WHITE)
            tabFormBtn.background = inactiveBg
            tabFormBtn.setTextColor(Color.parseColor("#334155"))
        }
    }

    private fun navigatePortal(rawUrl: String) {
        val trimmed = rawUrl.trim()
        val finalUrl = when {
            trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
            trimmed.contains(".") -> "https://$trimmed"
            else -> return
        }
        portalLoadedOnce = true
        urlInput.setText(finalUrl)
        switchTab(1)
        portalWebView.loadUrl(finalUrl)
    }

    private fun openFloatingAssistantSheet() {
        refreshSheetContent()
        sheetScrim.visibility = View.VISIBLE
    }

    private fun refreshSheetContent() {
        val obj = parseProfileSafely()
        val name = obj.optString("name", "").trim()
        val idTag = obj.optString("aadhaarNumber", "").ifBlank { obj.optString("panNumber", "") }.trim()
        sheetSummaryText.text = when {
            name.isNotBlank() && idTag.isNotBlank() -> "$name • $idTag"
            name.isNotBlank() -> name
            idTag.isNotBlank() -> idTag
            else -> "No extracted customer details yet — scan a card in the FormMitra tab first."
        }
        chipsContainer.removeAllViews()

        for ((key, label) in fieldChips) {
            val valStr = obj.optString(key, "").trim()
            if (valStr.isBlank()) continue
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = roundedBg(Color.parseColor("#F8FAFC"), 10, Color.parseColor("#E2E8F0"), 1)
                setPadding(dp(10), dp(8), dp(10), dp(8))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(6) }
                setOnClickListener {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText(label, valStr))
                    Toast.makeText(this@MainActivity, "$label copied", Toast.LENGTH_SHORT).show()
                }
            }
            val keyTv = TextView(this).apply {
                text = label
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#64748B"))
                layoutParams = LinearLayout.LayoutParams(dp(92), LinearLayout.LayoutParams.WRAP_CONTENT)
            }
            val valTv = TextView(this).apply {
                text = valStr
                textSize = 12f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#0F172A"))
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val copyBadge = TextView(this).apply {
                text = "Copy"
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(Color.parseColor("#0284C7"))
            }
            row.addView(keyTv)
            row.addView(valTv)
            row.addView(copyBadge)
            chipsContainer.addView(row)
        }
    }

    private fun triggerPortalFill(replaceExisting: Boolean) {
        val contentJs = loadAssetText("content.js")
        if (contentJs.isBlank()) {
            Toast.makeText(this, "Autofill script missing", Toast.LENGTH_SHORT).show()
            return
        }
        val safeProfile = parseProfileSafely().toString()
        val js = """
            (function() {
              try {
                if (typeof window.__formMitraHandleAsync !== 'function') {
                  $contentJs
                }
                var profile = $safeProfile;
                var msg = { type: 'FORMMITRA_FILL', profile: profile, replaceExisting: ${if (replaceExisting) "true" else "false"}, async: true };
                if (typeof window.__formMitraHandleAsync === 'function') {
                  window.__formMitraHandleAsync(msg).then(function(res) {
                    if (window.__fmAndroidPortal) window.__fmAndroidPortal.onPortalActionResult(JSON.stringify(res || {}));
                  });
                }
              } catch (e) {
                if (window.__fmAndroidPortal) window.__fmAndroidPortal.onPortalActionResult(JSON.stringify({ ok: false, error: String(e) }));
              }
            })();
        """.trimIndent()
        portalWebView.evaluateJavascript(js, null)
    }

    private fun triggerPortalUndo() {
        val js = """
            (function() {
              try {
                if (typeof window.__formMitraHandle === 'function') {
                  var res = window.__formMitraHandle({ type: 'FORMMITRA_UNDO' });
                  if (window.__fmAndroidPortal) window.__fmAndroidPortal.onPortalActionResult(JSON.stringify(Object.assign({ action: 'undo' }, res || {})));
                }
              } catch (e) {}
            })();
        """.trimIndent()
        portalWebView.evaluateJavascript(js, null)
    }

    private fun loadAssetText(name: String): String {
        return try {
            assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (_: Exception) {
            ""
        }
    }

    private fun parseProfileSafely(): JSONObject {
        return try {
            JSONObject(profileJson.ifBlank { "{}" })
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun collectShareIntentUris(inIntent: Intent?) {
        val action = inIntent?.action ?: return
        if (action == Intent.ACTION_SEND) {
            @Suppress("DEPRECATION")
            val uri = if (Build.VERSION.SDK_INT >= 33) {
                inIntent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                inIntent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (uri != null) pendingSharedUris.add(uri)
        } else if (action == Intent.ACTION_SEND_MULTIPLE) {
            @Suppress("DEPRECATION")
            val uris = if (Build.VERSION.SDK_INT >= 33) {
                inIntent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                inIntent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            }
            if (uris != null) pendingSharedUris.addAll(uris)
        }
    }

    private fun flushSharedUrisToWeb() {
        val uris = pendingSharedUris.toList()
        pendingSharedUris.clear()
        if (uris.isEmpty()) return

        Thread {
            val payload = JSONArray()
            for (uri in uris) {
                try {
                    val mime = contentResolver.getType(uri) ?: "image/jpeg"
                    val name = queryDisplayName(uri) ?: "shared-${System.currentTimeMillis()}.jpg"
                    val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: continue
                    val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    payload.put(JSONObject().apply {
                        put("name", name)
                        put("mime", mime)
                        put("base64", b64)
                    })
                } catch (_: Exception) {
                }
            }
            if (payload.length() > 0) {
                val jsonLiteral = JSONObject.quote(payload.toString())
                runOnUiThread {
                    switchTab(0)
                    formWebView.evaluateJavascript(
                        "window.__fmReceiveSharedFiles && window.__fmReceiveSharedFiles(JSON.parse($jsonLiteral));",
                        null
                    )
                }
            }
        }.start()
    }

    private fun queryDisplayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun handleDataOrBlobDownload(url: String, contentDisposition: String?, mimeType: String?) {
        val guessName = URLUtil.guessFileName(url, contentDisposition, mimeType ?: "application/octet-stream")
        if (url.startsWith("data:")) {
            val comma = url.indexOf(',')
            if (comma > 0) {
                val header = url.substring(5, comma)
                val mime = header.substringBefore(';').ifBlank { mimeType ?: "application/octet-stream" }
                val raw = url.substring(comma + 1)
                saveAndMaybeShare(raw, guessName, mime, false)
            }
            return
        }
        val js = """
            (function() {
              fetch(${JSONObject.quote(url)}).then(function(r) { return r.blob(); }).then(function(b) {
                var reader = new FileReader();
                reader.onloadend = function() {
                  if (window.FormMitraAndroid) {
                    window.FormMitraAndroid.saveOrShareFile(reader.result || '', ${JSONObject.quote(guessName)}, b.type || 'application/octet-stream', false);
                  }
                };
                reader.readAsDataURL(b);
              });
            })();
        """.trimIndent()
        formWebView.evaluateJavascript(js, null)
    }

    private fun saveAndMaybeShare(base64OrDataUrl: String, fileName: String, mimeType: String, shareNow: Boolean) {
        Thread {
            try {
                val pure = if (base64OrDataUrl.contains(",")) base64OrDataUrl.substringAfter(",") else base64OrDataUrl
                val bytes = Base64.decode(pure, Base64.DEFAULT)
                val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "formmitra-export" }

                var savedToDownloads = false
                if (!shareNow && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                        put(MediaStore.Downloads.MIME_TYPE, mimeType)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FormMitra")
                    }
                    val destUri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (destUri != null) {
                        contentResolver.openOutputStream(destUri)?.use { it.write(bytes) }
                        savedToDownloads = true
                    }
                }

                val shareFile = File(cacheDir, cleanName)
                FileOutputStream(shareFile).use { it.write(bytes) }
                val shareUri = FileProvider.getUriForFile(this, "${packageName}.files", shareFile)

                runOnUiThread {
                    if (savedToDownloads) {
                        Toast.makeText(this, "Saved to Downloads/FormMitra/$cleanName", Toast.LENGTH_SHORT).show()
                    }
                    if (shareNow || !savedToDownloads) {
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = mimeType
                            putExtra(Intent.EXTRA_STREAM, shareUri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        startActivity(Intent.createChooser(intent, "Share $cleanName"))
                    }
                }
            } catch (_: Exception) {
                runOnUiThread {
                    Toast.makeText(this, "Could not save file", Toast.LENGTH_SHORT).show()
                }
            }
        }.start()
    }

    private fun hideKeyboard(view: View) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.hideSoftInputFromWindow(view.windowToken, 0)
    }

    inner class AppBridge {
        @JavascriptInterface
        fun getVersion(): String = "1.0.0"

        @JavascriptInterface
        fun setProfileJson(json: String?) {
            if (!trustedAppOriginActive) return
            if (!json.isNullOrBlank()) {
                profileJson = json
            }
        }

        @JavascriptInterface
        fun openPortalUrl(url: String?) {
            if (!trustedAppOriginActive || !isSafeHttpUrl(url)) return
            runOnUiThread { navigatePortal(url!!) }
        }

        @JavascriptInterface
        fun fillInPortal(json: String?, replaceExisting: Boolean, targetUrl: String?) {
            if (!trustedAppOriginActive) return
            if (!json.isNullOrBlank()) profileJson = json
            runOnUiThread {
                val target = targetUrl?.trim().orEmpty()
                if (target.isNotBlank()) {
                    if (!isSafeHttpUrl(target)) return@runOnUiThread
                    pendingAutoFillAfterLoad = true
                    pendingReplaceExisting = replaceExisting
                    navigatePortal(target)
                } else if (!portalLoadedOnce) {
                    pendingAutoFillAfterLoad = true
                    pendingReplaceExisting = replaceExisting
                    switchTab(1)
                } else {
                    switchTab(1)
                    triggerPortalFill(replaceExisting)
                }
            }
        }

        @JavascriptInterface
        fun saveOrShareFile(base64Data: String?, fileName: String?, mimeType: String?, shareNow: Boolean) {
            if (!trustedAppOriginActive) return
            if (base64Data.isNullOrBlank()) return
            saveAndMaybeShare(
                base64Data,
                fileName?.ifBlank { "formmitra-file" } ?: "formmitra-file",
                mimeType?.ifBlank { "application/octet-stream" } ?: "application/octet-stream",
                shareNow
            )
        }
    }

    inner class PortalBridge {
        @JavascriptInterface
        fun onPortalActionResult(resultJson: String?) {
            val obj = try {
                JSONObject(resultJson ?: "{}")
            } catch (_: Exception) {
                JSONObject()
            }
            val filled = obj.optInt("filledCount", 0)
            val preserved = obj.optInt("preservedCount", 0)
            val undone = obj.optInt("undoneCount", 0)
            val action = obj.optString("action", "")
            val statusMsg = when {
                action == "undo" && undone > 0 -> "Undone — restored $undone fields"
                action == "undo" -> "Nothing to undo"
                filled > 0 && preserved > 0 -> "$filled filled • $preserved kept existing"
                filled > 0 -> "$filled fields filled"
                preserved > 0 -> "$preserved existing values kept (enable Overwrite to replace)"
                else -> "0 matching fields found on this page — use Copy chips below"
            }
            runOnUiThread {
                sheetStatusText.text = statusMsg
                sheetStatusText.visibility = View.VISIBLE
                if (sheetScrim.visibility != View.VISIBLE) {
                    refreshSheetContent()
                    sheetScrim.visibility = View.VISIBLE
                }
                Toast.makeText(this@MainActivity, statusMsg, Toast.LENGTH_SHORT).show()
            }
        }
    }
}
