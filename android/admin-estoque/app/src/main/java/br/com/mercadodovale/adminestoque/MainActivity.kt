package br.com.mercadodovale.adminestoque

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.TimePickerDialog
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.provider.OpenableColumns
import android.provider.MediaStore
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.GridLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import br.com.mercadodovale.adminestoque.data.SalesCache
import br.com.mercadodovale.adminestoque.data.VpsApiClient
import br.com.mercadodovale.adminestoque.domain.LabelSize
import br.com.mercadodovale.adminestoque.domain.LocationStockItem
import br.com.mercadodovale.adminestoque.domain.LocationTransferRules
import br.com.mercadodovale.adminestoque.domain.MarketplaceReturnRules
import br.com.mercadodovale.adminestoque.domain.PcReaderRole
import br.com.mercadodovale.adminestoque.domain.PcReaderRules
import br.com.mercadodovale.adminestoque.domain.ReturnItem
import br.com.mercadodovale.adminestoque.domain.ReturnOnTheWay
import br.com.mercadodovale.adminestoque.domain.ReturnOrder
import br.com.mercadodovale.adminestoque.domain.ReturnRecent
import br.com.mercadodovale.adminestoque.domain.SerializedUnit
import br.com.mercadodovale.adminestoque.domain.TransferCartLine
import br.com.mercadodovale.adminestoque.domain.TransferHistoryEntry
import br.com.mercadodovale.adminestoque.domain.TransferLineKind
import br.com.mercadodovale.adminestoque.domain.TransferLineResult
import br.com.mercadodovale.adminestoque.domain.MarketingCampaignInsight
import br.com.mercadodovale.adminestoque.domain.MarketingCampaignReport
import br.com.mercadodovale.adminestoque.domain.MarketingApproval
import br.com.mercadodovale.adminestoque.domain.MarketingCreativeCard
import br.com.mercadodovale.adminestoque.domain.MarketingMetricValues
import br.com.mercadodovale.adminestoque.domain.ProductLabelProduct
import br.com.mercadodovale.adminestoque.domain.SaleSummary
import br.com.mercadodovale.adminestoque.domain.SaleStatusGroup
import br.com.mercadodovale.adminestoque.domain.SalesChannel
import br.com.mercadodovale.adminestoque.domain.ShopeeProductReview
import br.com.mercadodovale.adminestoque.domain.StockDistribution
import br.com.mercadodovale.adminestoque.domain.StockLocationBox
import br.com.mercadodovale.adminestoque.domain.StockLocationContent
import br.com.mercadodovale.adminestoque.domain.StockTransferLine
import br.com.mercadodovale.adminestoque.printing.BluetoothPrinterClient
import br.com.mercadodovale.adminestoque.printing.GenericEscPosPrinterClient
import br.com.mercadodovale.adminestoque.printing.LabelRenderer
import br.com.mercadodovale.adminestoque.printing.P50PrinterClient
import br.com.mercadodovale.adminestoque.printing.PrinterConnectionState
import br.com.mercadodovale.adminestoque.printing.PrinterProfile
import br.com.mercadodovale.adminestoque.push.PushRegistration
import br.com.mercadodovale.adminestoque.push.SalesNotificationContract
import br.com.mercadodovale.adminestoque.push.SalesSoundSettings
import br.com.mercadodovale.adminestoque.ui.MdvPalette
import br.com.mercadodovale.adminestoque.ui.MdvShapes
import br.com.mercadodovale.adminestoque.ui.PrinterStatusView
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.NumberFormat
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private enum class MarketingMetricFormat { CURRENCY, INTEGER, DECIMAL, PERCENT, RATIO }

private data class MarketingMetricDefinition(
    val key: String,
    val label: String,
    val format: MarketingMetricFormat,
    val explanation: String,
    val interpretation: String,
    val zeroCanMeanUnmeasured: Boolean = false,
)

private data class MarketingMetricSection(
    val title: String,
    val subtitle: String,
    val metrics: List<MarketingMetricDefinition>,
)

class MainActivity : Activity() {
    private var token: String? = null
    private var currentLabelProduct: ProductLabelProduct? = null
    private var currentLabelSize = LabelSize.default
    private var currentScreen = SCREEN_DASHBOARD
    private var currentStockLocationId: String? = null
    private var currentStockLocationName: String? = null
    private var currentTransferLines: List<StockTransferLine> = emptyList()
    private var currentTransferTargetId: String? = null
    private var stockTransferFromSearch = false
    private var currentSalesChannel: SalesChannel? = null
    private var currentSaleId: String? = null
    // 0.16.0: devolução aberta (o que foi lido/digitado) para voltar a ela se a tela for recriada
    private var currentReturnQuery: String? = null
    private var currentSalesFilter: SaleStatusGroup = SaleStatusGroup.TO_SHIP
    private var currentShopeeConversationId: String = ""
    private var currentShopeeBuyerId: String = ""
    private var currentShopeeBuyerName: String = ""
    private var currentCustomLabelText: String = ""
    private var currentCustomLabelFontPercent: Int = 90
    private val syncingSalesChannels = mutableSetOf<SalesChannel>()
    private var moveOrigin: StockLocationBox? = null
    private var moveDestination: StockLocationBox? = null
    private var moveLines: List<TransferCartLine> = emptyList()
    private var moveLastResult: List<TransferCartLine> = emptyList()
    private var moveLocations: List<StockLocationBox> = emptyList()
    private var moveOriginItems: List<LocationStockItem> = emptyList()
    private var moveOriginLoaded = false
    private var moveDestinationQuantities: Map<String, Int> = emptyMap()
    private val moveSerializedProducts = mutableSetOf<String>()
    private val moveQuantityProducts = mutableSetOf<String>()
    private var saleReceiverRegistered = false
    private var labelPreview: ImageView? = null
    private var printerIndicator: PrinterStatusView? = null
    private var printerStatusText: TextView? = null
    private var printerConnectButton: Button? = null
    private var currentPrinterMessage = "Impressora desconectada."
    private var pendingCameraAction: (() -> Unit)? = null
    private var pendingWarrantyPhotoFile: File? = null
    private var pendingPcReaderPhoto: File? = null
    private val pcReaderValues = linkedMapOf<PcReaderRole, String>()
    private var pendingWarrantySale: SaleSummary? = null
    private lateinit var p50PrinterClient: P50PrinterClient
    private lateinit var genericPrinterClient: GenericEscPosPrinterClient
    private var activePrinterProfile = PrinterProfile.MARKLIFE_P50
    private val printerClient: BluetoothPrinterClient
        get() = when (activePrinterProfile) {
            PrinterProfile.MARKLIFE_P50 -> p50PrinterClient
            PrinterProfile.GENERIC_ESC_POS -> genericPrinterClient
        }
    private val green: Int get() = pal.primary
    private val blue: Int get() = pal.info
    private val salePushReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val channel = SalesChannel.fromApiKey(
                intent?.getStringExtra(SalesNotificationContract.EXTRA_SALES_CHANNEL),
            ) ?: return
            if (
                currentScreen == SCREEN_SALES_LIST &&
                currentSalesChannel == channel &&
                channel !in syncingSalesChannels
            ) {
                showSalesList(channel)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activePrinterProfile = PrinterProfile.fromPreference(
            sessionPreferences.getString(PRINTER_PROFILE_KEY, null),
        )
        p50PrinterClient = P50PrinterClient(applicationContext) { state, message ->
            onPrinterState(PrinterProfile.MARKLIFE_P50, state, message)
        }
        genericPrinterClient = GenericEscPosPrinterClient(applicationContext) { state, message ->
            onPrinterState(PrinterProfile.GENERIC_ESC_POS, state, message)
        }.apply {
            selectedDeviceAddress = sessionPreferences.getString(GENERIC_PRINTER_ADDRESS_KEY, null)
        }
        token = sessionPreferences.getString(SESSION_TOKEN_KEY, null)
        currentLabelProduct = (
            savedInstanceState?.getString(STATE_LABEL_PRODUCT)
                ?: sessionPreferences.getString(LABEL_PRODUCT_KEY, null)
            )?.let { ProductLabelProduct.fromStateJson(it) }
        currentScreen = savedInstanceState?.getString(STATE_SCREEN) ?: SCREEN_DASHBOARD
        currentStockLocationId = savedInstanceState?.getString(STATE_STOCK_LOCATION_ID)
        currentStockLocationName = savedInstanceState?.getString(STATE_STOCK_LOCATION_NAME)
        currentTransferLines = savedInstanceState
            ?.getString(STATE_TRANSFER_LINES)
            ?.let(StockTransferLine::fromStateJson)
            .orEmpty()
        currentTransferTargetId = savedInstanceState?.getString(STATE_TRANSFER_TARGET_ID)
        currentSalesChannel = SalesChannel.fromApiKey(
            savedInstanceState?.getString(STATE_SALES_CHANNEL),
        )
        currentSaleId = savedInstanceState?.getString(STATE_SALE_ID)
        currentReturnQuery = savedInstanceState?.getString(STATE_RETURN_QUERY)
        currentSalesFilter = savedInstanceState
            ?.getString(STATE_SALES_FILTER)
            ?.let { value -> SaleStatusGroup.entries.firstOrNull { it.name == value } }
            ?: SaleStatusGroup.TO_SHIP
        currentShopeeConversationId = savedInstanceState?.getString(STATE_SHOPEE_CONVERSATION_ID).orEmpty()
        currentShopeeBuyerId = savedInstanceState?.getString(STATE_SHOPEE_BUYER_ID).orEmpty()
        currentShopeeBuyerName = savedInstanceState?.getString(STATE_SHOPEE_BUYER_NAME).orEmpty()
        currentCustomLabelText = savedInstanceState?.getString(STATE_CUSTOM_LABEL_TEXT).orEmpty()
        currentCustomLabelFontPercent = savedInstanceState
            ?.getInt(STATE_CUSTOM_LABEL_FONT_PERCENT, 90)
            ?.coerceIn(40, 100)
            ?: 90
        moveOrigin = savedInstanceState?.getString(STATE_MOVE_ORIGIN)?.let(::locationFromState)
        moveDestination = savedInstanceState?.getString(STATE_MOVE_DESTINATION)?.let(::locationFromState)
        moveLines = TransferCartLine.listFromJson(savedInstanceState?.getString(STATE_MOVE_LINES))
        if (token.isNullOrBlank()) {
            showLogin()
        } else if (handleSaleIntent(intent)) {
            Unit
        } else {
            when (currentScreen) {
                SCREEN_SALES_DETAIL -> {
                    val channel = currentSalesChannel
                    val saleId = currentSaleId
                    if (channel != null && !saleId.isNullOrBlank()) {
                        showSaleDetailsFromApi(channel, saleId)
                    } else {
                        showSalesOverview()
                    }
                }
                SCREEN_SALES_LIST -> currentSalesChannel?.let(::showSalesList) ?: showSalesOverview()
                SCREEN_SALES_SOUND -> showSalesSoundSettings()
                SCREEN_SHOPEE_REVIEWS -> showShopeeProductReviews()
                // shopee-token-keeper-v1: chat da Shopee saiu do app; quem estava na conversa volta para o Atendimento Shopee.
                SCREEN_SHOPEE_CONVERSATION, SCREEN_SHOPEE_CONVERSATIONS -> showShopeeSupport()
                SCREEN_SHOPEE_SUPPORT -> showShopeeSupport()
                SCREEN_MARKETING -> showMarketingCampaigns()
                SCREEN_SALES -> showSalesOverview()
                SCREEN_LABELS -> showLabels()
                SCREEN_CUSTOM_LABEL -> showCustomLabel()
                SCREEN_STOCK_CONTENTS -> {
                    val locationId = currentStockLocationId
                    if (locationId.isNullOrBlank()) showStockLocations()
                    else showStockLocationContents(
                        locationId,
                        currentStockLocationName ?: "Caixa",
                    )
                }
                SCREEN_STOCK_TRANSFER -> {
                    if (currentTransferLines.isEmpty()) {
                        showStockLocations()
                    } else {
                        showStockBatchTransfer(currentTransferLines)
                    }
                }
                SCREEN_STOCK_BATCH_BUILD -> showStockBatchBuilder()
                SCREEN_STOCK_DISTRIBUTE -> showStockLocations()
                SCREEN_LOCATION_TRANSFER -> showLocationTransfer()
                SCREEN_RETURNS -> showReturns()
                SCREEN_PC_READER -> showPcReader()
                SCREEN_RETURN_ORDER -> currentReturnQuery?.let { openReturnSearch(it) } ?: showReturns()
                SCREEN_STOCK -> showStockLocations()
                SCREEN_PERMISSIONS -> showPermissions()
                else -> showDashboard()
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_SCREEN, currentScreen)
        outState.putString(STATE_STOCK_LOCATION_ID, currentStockLocationId)
        outState.putString(STATE_STOCK_LOCATION_NAME, currentStockLocationName)
        outState.putString(STATE_TRANSFER_TARGET_ID, currentTransferTargetId)
        outState.putString(STATE_SALES_CHANNEL, currentSalesChannel?.apiKey)
        outState.putString(STATE_SALE_ID, currentSaleId)
        outState.putString(STATE_RETURN_QUERY, currentReturnQuery)
        outState.putString(STATE_SALES_FILTER, currentSalesFilter.name)
        outState.putString(STATE_SHOPEE_CONVERSATION_ID, currentShopeeConversationId)
        outState.putString(STATE_SHOPEE_BUYER_ID, currentShopeeBuyerId)
        outState.putString(STATE_SHOPEE_BUYER_NAME, currentShopeeBuyerName)
        outState.putString(STATE_CUSTOM_LABEL_TEXT, currentCustomLabelText)
        outState.putInt(STATE_CUSTOM_LABEL_FONT_PERCENT, currentCustomLabelFontPercent)
        moveOrigin?.let { outState.putString(STATE_MOVE_ORIGIN, locationToState(it)) }
        moveDestination?.let { outState.putString(STATE_MOVE_DESTINATION, locationToState(it)) }
        if (moveLines.isNotEmpty()) outState.putString(STATE_MOVE_LINES, TransferCartLine.listToJson(moveLines))
        currentLabelProduct?.let { outState.putString(STATE_LABEL_PRODUCT, it.toStateJson()) }
        if (currentTransferLines.isNotEmpty()) {
            outState.putString(
                STATE_TRANSFER_LINES,
                StockTransferLine.toStateJson(currentTransferLines),
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (!token.isNullOrBlank()) handleSaleIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        if (!token.isNullOrBlank()) PushRegistration.refresh(applicationContext)
        if (!saleReceiverRegistered) {
            val filter = IntentFilter(SalesNotificationContract.ACTION_SALE_RECEIVED)
            ContextCompat.registerReceiver(
                this,
                salePushReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            saleReceiverRegistered = true
        }
    }

    override fun onStop() {
        if (saleReceiverRegistered) {
            unregisterReceiver(salePushReceiver)
            saleReceiverRegistered = false
        }
        super.onStop()
    }

    override fun onDestroy() {
        p50PrinterClient.close()
        genericPrinterClient.close()
        super.onDestroy()
    }

    private fun onPrinterState(
        profile: PrinterProfile,
        state: PrinterConnectionState,
        message: String,
    ) {
        if (profile != activePrinterProfile) return
        runOnUiThread {
            currentPrinterMessage = message
            printerIndicator?.setState(state)
            printerStatusText?.apply {
                text = message
                setTextColor(
                    when (state) {
                        PrinterConnectionState.CONNECTED -> pal.success
                        PrinterConnectionState.PRINTING -> blue
                        PrinterConnectionState.ERROR -> pal.danger
                        else -> pal.muted
                    }
                )
            }
            printerConnectButton?.apply {
                visibility = if (
                    state == PrinterConnectionState.CONNECTED ||
                    state == PrinterConnectionState.PRINTING
                ) View.GONE else View.VISIBLE
                isEnabled = state != PrinterConnectionState.CONNECTING
                text = if (state == PrinterConnectionState.CONNECTING) {
                    "Conectando à ${activePrinterProfile.shortName}…"
                } else {
                    "Conectar à ${activePrinterProfile.shortName}"
                }
            }
        }
    }

    private fun screen(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(12), dp(16), dp(32))
        setBackgroundColor(pal.bg)
        setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(dp(16), systemBarTop(insets) + dp(12), dp(16), dp(32) + systemBarBottom(insets))
            insets
        }
    }

    private fun showContent(root: LinearLayout) {
        printerIndicator = null
        printerStatusText = null
        printerConnectButton = null
        labelPreview = null
        setContentView(ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(pal.bg)
            addView(root)
        })
    }

    private fun showLogin() {
        currentScreen = SCREEN_LOGIN
        val root = screen()
        root.gravity = Gravity.CENTER_VERTICAL
        root.addView(
            iconBadge(R.drawable.ic_store_outline, MdvPalette.Tone.PRIMARY, 64).apply {
                (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(16)
            },
        )
        root.addView(text("Mercado do Vale", 13, pal.primary).apply {
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            letterSpacing = 0.06f
            setPadding(0, 0, 0, dp(2))
        })
        root.addView(text("Gestão MDV", 30, pal.text))
        root.addView(text("Entre com uma conta administrativa da VPS.", 16, pal.muted))
        val form = sectionCard()
        val user = field("E-mail ou CPF")
        val password = field("Senha", true)
        val status = text("", 14, pal.muted)
        form.addView(user)
        form.addView(password)
        root.addView(form)
        root.addView(primaryButton("Entrar") {
            status.text = "Autenticando…"
            runAsync {
                val result = VpsApiClient.login(user.text.toString(), password.text.toString())
                runOnUiThread {
                    result.fold(
                        onSuccess = { accessToken ->
                            token = accessToken
                            sessionPreferences.edit().putString(SESSION_TOKEN_KEY, accessToken).apply()
                            requestSalesNotificationPermission()
                            PushRegistration.refresh(applicationContext)
                            if (!handleSaleIntent(intent)) showDashboard()
                        },
                        onFailure = { status.text = it.message ?: "Não foi possível entrar." },
                    )
                }
            }
        })
        root.addView(status)
        root.addView(appVersionText())
        showContent(root)
    }

    private fun showDashboard() {
        currentScreen = SCREEN_DASHBOARD
        val root = screen()
        val pendingSales = SalesChannel.entries.sumOf { SalesCache.pendingIds(applicationContext, it).size }
        val permissionsOk = listOf(
            hasCameraPermission(),
            hasBluetoothPermission(),
            hasSalesNotificationPermission(),
        ).count { it }

        root.addView(
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(2), dp(4), 0, dp(8))
                addView(
                    LinearLayout(this@MainActivity).apply {
                        orientation = LinearLayout.VERTICAL
                        addView(text("Mercado do Vale", 13, pal.primary).apply {
                            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                            letterSpacing = 0.06f
                            setPadding(0, 0, 0, dp(2))
                        })
                        addView(text("Gestão MDV", 30, pal.text))
                        addView(text("Escolha uma operação", 15, pal.muted).apply { setPadding(0, 0, 0, 0) })
                    },
                    LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                )
                addView(
                    iconBadge(R.drawable.ic_store_outline, MdvPalette.Tone.PRIMARY, 52),
                )
            },
        )

        root.addView(sectionTitle("Vendas"))
        root.addView(
            tileGrid(
                listOf(
                    dashboardTile(
                        R.drawable.ic_cart_outline,
                        "Vendas e notificações",
                        "Online, PDV, Shopee, TikTok e Mercado Livre.",
                        MdvPalette.Tone.PRIMARY,
                        badge = if (pendingSales > 0) "$pendingSales nova(s)" else null,
                        badgeTone = MdvPalette.Tone.DANGER,
                    ) { showSalesOverview() },
                    dashboardTile(
                        R.drawable.ic_star_outline,
                        "Atendimento Shopee",
                        "Avaliações dos produtos e do comprador.",
                        MdvPalette.Tone.SHOPEE,
                    ) { showShopeeSupport() },
                ),
            ),
        )
        // 0.16.0: devolução de marketplace pela etiqueta (QR do carimbo), com o contador dos pedidos a caminho
        val returnsCard = card(
            "Devoluções",
            "Ler o QR da etiqueta e destinar os itens.",
            R.drawable.ic_keyboard_return,
            MdvPalette.Tone.WARNING,
        ) { showReturns() }
        root.addView(returnsCard)
        loadReturnsOnTheWayCount(returnsCard)
        // 0.17.0: o celular vira leitor da etiqueta para a tela do MdV no PC
        root.addView(card(
            "Leitor do PC",
            "Lê IMEI 1, IMEI 2, serial e EAN e põe cada um no seu campo da tela do MdV no PC.",
            R.drawable.ic_barcode_scan,
            MdvPalette.Tone.INFO,
        ) { showPcReader() })

        root.addView(sectionTitle("Estoque"))
        root.addView(
            card(
                "Transferir entre locais",
                "Origem, destino e itens numa tela só.",
                R.drawable.ic_swap_horizontal_bold,
            ) { showLocationTransfer() },
        )
        root.addView(
            tileGrid(
                listOf(
                    dashboardTile(
                        R.drawable.ic_package_variant_closed,
                        "Movimentar estoque",
                        "Caixas, produtos e locais.",
                        MdvPalette.Tone.PRIMARY,
                    ) { showStockLocations() },
                    dashboardTile(
                        R.drawable.ic_archive_outline,
                        "Transferência em lote",
                        "Vários produtos, várias origens.",
                        MdvPalette.Tone.INFO,
                    ) {
                        currentTransferLines = emptyList()
                        currentTransferTargetId = null
                        showStockBatchBuilder()
                    },
                ),
            ),
        )

        root.addView(sectionTitle("Etiquetas"))
        root.addView(
            tileGrid(
                listOf(
                    dashboardTile(
                        R.drawable.ic_printer_outline,
                        "Imprimir etiquetas",
                        "Visualizar e imprimir na P50 ou genérica.",
                        MdvPalette.Tone.VIOLET,
                    ) { showLabels() },
                    dashboardTile(
                        R.drawable.ic_tag_text_outline,
                        "Etiqueta avulsa",
                        "Texto livre com prévia.",
                        MdvPalette.Tone.VIOLET,
                    ) { showCustomLabel() },
                ),
            ),
        )

        root.addView(sectionTitle("Marketing"))
        root.addView(
            tileGrid(
                listOf(
                    dashboardTile(
                        R.drawable.ic_instagram,
                        "Campanhas Instagram",
                        "Vendas, conversas, gasto e alcance.",
                        MdvPalette.Tone.INFO,
                    ) { showMarketingCampaigns() },
                    dashboardTile(
                        R.drawable.ic_check_decagram_outline,
                        "Central de Aprovações",
                        "Aprovar ou rejeitar ações.",
                        MdvPalette.Tone.WARNING,
                    ) { showMarketingCampaigns() },
                ),
            ),
        )

        root.addView(sectionTitle("Celular"))
        root.addView(
            tileGrid(
                listOf(
                    dashboardTile(
                        R.drawable.ic_shield_check_outline,
                        "Permissões do celular",
                        if (permissionsOk == 3) "Tudo autorizado." else "${3 - permissionsOk} pendente(s).",
                        if (permissionsOk == 3) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.WARNING,
                        badge = "$permissionsOk/3",
                    ) { showPermissions() },
                    dashboardTile(
                        R.drawable.ic_volume_high,
                        "Som das vendas",
                        "Toque, volume e horário.",
                        MdvPalette.Tone.NEUTRAL,
                    ) { showSalesSoundSettings() },
                ),
            ),
        )
        root.addView(outlinedButton("Sair") {
            val accessToken = token.orEmpty()
            PushRegistration.unregister(applicationContext, accessToken)
            token = null
            currentLabelProduct = null
            sessionPreferences.edit()
                .remove(SESSION_TOKEN_KEY)
                .remove(LABEL_PRODUCT_KEY)
                .apply()
            SalesCache.clearAll(applicationContext)
            printerClient.close()
            showLogin()
        }.apply {
            setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_logout, 0, 0, 0)
            compoundDrawablePadding = dp(8)
            compoundDrawableTintList = ColorStateList.valueOf(pal.muted)
            (layoutParams as LinearLayout.LayoutParams).topMargin = dp(8)
        })
        root.addView(appVersionText())
        showContent(root)
    }

    private fun showMarketingCampaigns(initialPreset: String = "last_7d") {
        currentScreen = SCREEN_MARKETING
        val root = screen()
        root.addView(back("Campanhas Instagram") { showDashboard() })
        root.addView(
            header(
                "Campanhas Instagram",
                "Indicadores oficiais da Meta.\nCada item explica o que representa.",
            ),
        )
        val approvalStatus = text("Carregando aprovações…", 15, pal.muted)
        val approvalContent = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val approvalsCard = sectionCard(
            "Central de Aprovações",
            "Revise alvo, impacto, critério de sucesso e reversão.\nAprovar aqui = aprovar no Gestão MV web.",
            MdvPalette.Tone.INFO,
        )
        approvalsCard.addView(button("Atualizar aprovações") {
            loadMarketingApprovals(approvalStatus, approvalContent)
        })
        approvalsCard.addView(approvalStatus)
        root.addView(approvalsCard)
        root.addView(approvalContent)
        val periodLabels = MARKETING_PERIODS.map { it.second }
        val periodSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                periodLabels,
            )
            setSelection(MARKETING_PERIODS.indexOfFirst { it.first == initialPreset }.coerceAtLeast(0))
        }
        val status = text("Carregando indicadores…", 15, pal.muted)
        val content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val periodCard = sectionCard("Indicadores", "Escolha o período.")
        periodCard.addView(periodSpinner)
        periodCard.addView(button("Atualizar indicadores") {
            val preset = MARKETING_PERIODS.getOrNull(periodSpinner.selectedItemPosition)?.first ?: "last_7d"
            loadMarketingCampaigns(preset, status, content)
        })
        periodCard.addView(status)
        root.addView(periodCard)
        root.addView(content)
        showContent(root)
        loadMarketingApprovals(approvalStatus, approvalContent)
        loadMarketingCampaigns(initialPreset, status, content)
    }

    private fun loadMarketingApprovals(status: TextView, content: LinearLayout) {
        status.text = "Buscando aprovações…"
        content.removeAllViews()
        runAsync {
            val result = VpsApiClient(token.orEmpty()).get("/admin/marketing/approvals?limit=30")
            runOnUiThread {
                result.fold(
                    onSuccess = { body ->
                        runCatching { MarketingApproval.parseList(body) }.fold(
                            onSuccess = { approvals ->
                                val active = approvals.filter {
                                    it.status in setOf("pending", "approved", "executing")
                                }
                                val recentFailures = approvals.filter { it.status == "failed" }.take(5)
                                val recentDecisions = approvals.filter {
                                    it.status in setOf("succeeded", "rejected", "cancelled", "expired")
                                }.take(8)
                                val pending = active.count { it.status == "pending" }
                                val executing = active.count { it.status in setOf("approved", "executing") }
                                status.text = if (active.isEmpty()) {
                                    "Nenhuma ação aguardando. As últimas decisões continuam visíveis abaixo."
                                } else {
                                    buildList {
                                        if (pending > 0) add("$pending aguardando sua decisão")
                                        if (executing > 0) add("$executing em andamento")
                                    }.joinToString(" · ")
                                }
                                content.removeAllViews()
                                if (active.isNotEmpty()) {
                                    content.addView(sectionTitle("Ações atuais"))
                                }
                                active.forEach { approval ->
                                    content.addView(
                                        marketingApprovalCard(approval) {
                                            showMarketingApprovalReview(approval, status, content, false)
                                        },
                                    )
                                }
                                if (recentDecisions.isNotEmpty()) {
                                    content.addView(sectionTitle("Últimas decisões e resultados"))
                                    content.addView(
                                        text(
                                            "Estes comprovantes permanecem na tela. Aprovação de criativo não significa anúncio em veiculação.",
                                            14,
                                            pal.muted,
                                        ),
                                    )
                                }
                                recentDecisions.forEach { approval ->
                                    content.addView(
                                        marketingApprovalCard(approval, historical = true) {
                                            showMarketingApprovalReview(approval, status, content, false)
                                        },
                                    )
                                }
                                if (recentFailures.isNotEmpty()) {
                                    content.addView(sectionTitle("Histórico recente"))
                                    content.addView(
                                        text(
                                            "Tentativas encerradas ficam aqui apenas para consulta e não representam falha atual.",
                                            14,
                                            pal.muted,
                                        ),
                                    )
                                }
                                recentFailures.forEach { approval ->
                                    val superseded = approvals.any {
                                        it.status == "succeeded" &&
                                            it.title == approval.title &&
                                            it.createdAt > approval.createdAt
                                    }
                                    content.addView(
                                        marketingApprovalCard(approval, historical = true, superseded = superseded) {
                                            showMarketingApprovalReview(approval, status, content, superseded)
                                        },
                                    )
                                }
                            },
                            onFailure = { status.text = it.message ?: "Resposta de aprovações inválida." },
                        )
                    },
                    onFailure = { error ->
                        val message = error.message ?: "Não foi possível carregar as aprovações."
                        if (VpsApiClient.isUnauthorized(error)) {
                            handleProtectedApiFailure(error, status, message)
                        } else {
                            status.text = message
                        }
                    },
                )
            }
        }
    }

    private fun marketingApprovalCard(
        approval: MarketingApproval,
        historical: Boolean = false,
        superseded: Boolean = false,
        review: () -> Unit,
    ) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(8))
        surface(pal.surface)
        val displayStatus = when {
            superseded -> "Tentativa antiga — substituída com sucesso"
            else -> approval.persistentStatusLabel()
        }
        val statusTone = when {
            superseded -> MdvPalette.Tone.SUCCESS
            approval.status == "succeeded" -> MdvPalette.Tone.SUCCESS
            approval.status == "pending" -> MdvPalette.Tone.WARNING
            approval.status in setOf("rejected", "cancelled", "expired", "failed") -> MdvPalette.Tone.DANGER
            else -> MdvPalette.Tone.INFO
        }
        addView(chipRow(chip(displayStatus, statusTone)))
        addView(text(approval.title, 18, pal.text))
        addView(text(approval.campaignSummary(), 14, pal.muted))
        addView(text(approval.publicationExplanation(), 14, pal.muted))
        addView(text(approval.financialSummary(), 14, pal.muted))
        approval.creativeCards().takeIf { it.isNotEmpty() }?.let { cards ->
            addView(text("Prévia dos criativos", 15, pal.violet))
            addView(marketingCreativeGallery(cards.take(4)))
        }
        if (approval.lastError.isNotBlank()) {
            addView(text("Motivo desta tentativa: ${approval.errorExplanation()}", 14, pal.muted))
        }
        addView(
            button(
                when {
                    approval.status == "pending" -> "Revisar e decidir"
                    historical -> "Ver comprovante"
                    else -> "Ver detalhes"
                },
                review,
            ).apply {
                if (approval.status == "pending") {
                    setBackgroundResource(R.drawable.bg_button_primary)
                    setTextColor(pal.onPrimary)
                }
            },
        )
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun showMarketingApprovalReview(
        approval: MarketingApproval,
        status: TextView,
        content: LinearLayout,
        superseded: Boolean,
    ) {
        val reviewContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(12))
            addView(text(approval.reviewText(superseded), 15, pal.muted))
            approval.creativeCards().takeIf { it.isNotEmpty() }?.let { cards ->
                addView(text("Criativos que você está aprovando", 18, pal.violet))
                addView(marketingCreativeGallery(cards))
            }
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle(approval.title)
            .setView(ScrollView(this).apply { addView(reviewContent) })
            .setNegativeButton("Fechar", null)
        if (approval.status == "pending") {
            dialog.setNeutralButton("Rejeitar") { _, _ ->
                showMarketingApprovalRejection(approval, status, content)
            }
            dialog.setPositiveButton("Confirmar aprovação") { _, _ ->
                decideMarketingApproval(approval, "approve", null, status, content)
            }
        }
        dialog.show()
    }

    private fun marketingCreativeGallery(cards: List<MarketingCreativeCard>) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        cards.forEach { card ->
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    setPadding(dp(10), dp(10), dp(10), dp(10))
                    surface(pal.surfaceVariant)
                    val photo = ImageView(this@MainActivity).apply {
                        scaleType = ImageView.ScaleType.FIT_CENTER
                        surface(pal.surface)
                    }
                    addView(photo, LinearLayout.LayoutParams(dp(96), dp(96)).apply { marginEnd = dp(12) })
                    addView(
                        LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.VERTICAL
                            val price = NumberFormat.getCurrencyInstance(Locale("pt", "BR")).format(card.priceCents / 100.0)
                            addView(text(card.name, 15, pal.text))
                            addView(text(price, 17, pal.success))
                            addView(text("Código: ${card.sku} · estoque ${card.stock}", 12, pal.muted))
                            if (card.whatsappMessage.isNotBlank()) addView(text(card.whatsappMessage, 12, pal.success))
                        },
                        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                    )
                    loadProductImage(card.imageUrl, photo)
                },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(8)
                },
            )
        }
    }

    private fun showMarketingApprovalRejection(
        approval: MarketingApproval,
        status: TextView,
        content: LinearLayout,
    ) {
        val note = EditText(this).apply {
            hint = "Explique por que a ação foi rejeitada"
            minLines = 3
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Rejeitar ação")
            .setView(note)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Confirmar rejeição", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val reason = note.text.toString().trim()
                if (reason.isBlank()) {
                    note.error = "Informe o motivo da rejeição."
                } else {
                    dialog.dismiss()
                    decideMarketingApproval(approval, "reject", reason, status, content)
                }
            }
        }
        dialog.show()
    }

    private fun decideMarketingApproval(
        approval: MarketingApproval,
        decision: String,
        note: String?,
        status: TextView,
        content: LinearLayout,
    ) {
        status.text = if (decision == "approve") "Registrando aprovação…" else "Registrando rejeição…"
        runAsync {
            val payload = JSONObject().put("decision", decision)
            if (!note.isNullOrBlank()) payload.put("note", note)
            val result = VpsApiClient(token.orEmpty()).post(
                "/admin/marketing/approvals/${URLEncoder.encode(approval.id, "UTF-8")}/decision",
                payload,
            )
            runOnUiThread {
                result.fold(
                    onSuccess = {
                        Toast.makeText(
                            this,
                            if (decision == "approve") "Ação aprovada." else "Ação rejeitada.",
                            Toast.LENGTH_LONG,
                        ).show()
                        loadMarketingApprovals(status, content)
                    },
                    onFailure = { error ->
                        val message = error.message ?: "Não foi possível registrar a decisão."
                        if (VpsApiClient.isUnauthorized(error)) {
                            handleProtectedApiFailure(error, status, message)
                        } else {
                            status.text = message
                        }
                    },
                )
            }
        }
    }

    private fun loadMarketingCampaigns(
        datePreset: String,
        status: TextView,
        content: LinearLayout,
    ) {
        status.text = "Buscando dados oficiais da Meta…"
        content.removeAllViews()
        runAsync {
            val result = VpsApiClient(token.orEmpty()).get(
                "/admin/marketing/meta/insights?datePreset=${URLEncoder.encode(datePreset, "UTF-8")}",
            )
            runOnUiThread {
                result.fold(
                    onSuccess = { body ->
                        runCatching { MarketingCampaignReport.parse(body) }.fold(
                            onSuccess = { report -> renderMarketingCampaignReport(report, status, content) },
                            onFailure = { status.text = it.message ?: "Resposta de indicadores inválida." },
                        )
                    },
                    onFailure = { error ->
                        val message = when (error) {
                            is VpsApiClient.HttpException -> when (error.statusCode) {
                                404 -> "O painel de campanhas ainda precisa ser publicado na VPS."
                                409 -> "Conecte a conta Meta e selecione a conta de anúncios no Gestão MV web."
                                else -> error.message ?: "Não foi possível carregar os indicadores."
                            }
                            else -> error.message ?: "Não foi possível carregar os indicadores."
                        }
                        if (VpsApiClient.isUnauthorized(error)) {
                            handleProtectedApiFailure(error, status, message)
                        } else {
                            status.text = message
                        }
                    },
                )
            }
        }
    }

    private fun renderMarketingCampaignReport(
        report: MarketingCampaignReport,
        status: TextView,
        content: LinearLayout,
    ) {
        status.text = if (report.campaigns.isEmpty()) {
            "Nenhuma entrega de campanha registrada no período."
        } else {
            "${report.campaigns.size} campanha(s) • ${report.currentSince} até ${report.currentUntil}"
        }
        content.removeAllViews()
        content.addView(marketingOverview(report.totals))
        content.addView(
            text(
                "Comparação: ${report.previousSince} até ${report.previousUntil}. ${report.attribution}",
                13,
                pal.subtle,
            ),
        )
        report.campaigns.forEach { campaign ->
            content.addView(
                marketingCampaignCard(
                    campaign,
                    report.previousByCampaign[campaign.id],
                ),
            )
        }
        content.addView(
            text(
                "Atenção: conversa, compra, receita ou ROAS zerados podem indicar mensuração incompleta entre anúncio, WhatsApp, bot e fechamento — não necessariamente ausência de venda.",
                14,
                pal.warning,
            ),
        )
    }

    private fun marketingOverview(totals: MarketingMetricValues) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(8))
        surface(pal.infoContainer)
        addView(text("Resumo do período", 18, pal.info))
        addView(text("Gasto: ${formatMarketingMetric(totals.spend, MarketingMetricFormat.CURRENCY, false)}", 17, pal.text))
        addView(text("Conversas atribuídas: ${formatMarketingMetric(totals.conversations, MarketingMetricFormat.INTEGER, totals.conversations == 0.0)}", 16, pal.text))
        addView(text("Compras atribuídas: ${formatMarketingMetric(totals.purchases, MarketingMetricFormat.INTEGER, totals.purchases == 0.0)}", 16, pal.text))
        addView(text("ROAS: ${formatMarketingMetric(totals.roas, MarketingMetricFormat.RATIO, totals.roas == 0.0)}", 16, pal.text))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(16)
        }
    }

    private fun marketingCampaignCard(
        campaign: MarketingCampaignInsight,
        previous: MarketingCampaignInsight?,
    ) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(10))
        surface(pal.surface)
        addView(text(campaign.name, 19, pal.text))
        addView(
            chipRow(
                chip(
                    when (campaign.status) {
                        "ACTIVE" -> "● Em veiculação"
                        "PAUSED" -> "● Pausada — sem veiculação"
                        "ARCHIVED" -> "● Arquivada — sem veiculação"
                        else -> "Status da Meta: ${campaign.status}"
                    },
                    if (campaign.status == "ACTIVE") MdvPalette.Tone.SUCCESS else MdvPalette.Tone.NEUTRAL,
                ),
            ),
        )
        campaign.followers?.let { addView(marketingFollowerView(it)) }
        MARKETING_METRIC_SECTIONS.forEach { section ->
            addView(text(section.title, 17, pal.text).apply { setPadding(0, dp(10), 0, dp(2)) })
            addView(text(section.subtitle, 13, pal.subtle))
            section.metrics.forEach { definition ->
                addView(
                    marketingMetricView(
                        definition,
                        campaign.metrics[definition.key],
                        previous?.metrics?.get(definition.key) ?: 0.0,
                    ),
                )
            }
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(18)
        }
    }

    private fun marketingFollowerView(followers: br.com.mercadodovale.adminestoque.domain.MarketingFollowerTracking) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(14), dp(14), dp(6))
        surface(pal.successContainer, 12)
        addView(text("Crescimento de seguidores durante a campanha", 17, pal.success))
        addView(text("Seguidores no início: ${followers.baselineFollowers?.let(MARKETING_INTEGER::format) ?: "será registrado ao ativar"}", 15, pal.text))
        addView(text("Seguidores atuais: ${followers.currentFollowers?.let(MARKETING_INTEGER::format) ?: "indisponível"}", 15, pal.text))
        val gained = followers.gainedFollowers
        addView(text("Aumento observado: ${gained?.let { "${if (it >= 0) "+" else ""}${MARKETING_INTEGER.format(it)}" } ?: "a calcular"}", 15, pal.text))
        val growth = followers.growthPercent
        addView(text("Crescimento: ${growth?.let { "${if (it >= 0) "+" else ""}${MARKETING_DECIMAL.format(it)}%" } ?: "a calcular"}", 15, pal.text))
        addView(text(followers.explanation, 13, pal.success))
        addView(text("Indicador auxiliar da conta; vendas e conversas qualificadas continuam sendo o objetivo principal.", 13, pal.muted))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(10)
            bottomMargin = dp(12)
        }
    }

    private fun marketingMetricView(
        definition: MarketingMetricDefinition,
        current: Double,
        previous: Double,
    ) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(12), dp(14), dp(4))
        surface(pal.surfaceVariant, 12)
        val unavailable = definition.zeroCanMeanUnmeasured && current == 0.0
        addView(text(definition.label, 15, pal.muted))
        addView(text(formatMarketingMetric(current, definition.format, unavailable), 20, pal.text))
        if (!unavailable && previous != 0.0) {
            val change = (current - previous) / kotlin.math.abs(previous) * 100.0
            addView(text("${if (change >= 0) "+" else ""}${MARKETING_DECIMAL.format(change)}% vs. período anterior", 12, pal.subtle))
        }
        addView(text("O que representa: ${definition.explanation}", 13, pal.muted))
        addView(text("Como interpretar: ${definition.interpretation}", 13, pal.muted))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(10)
        }
    }

    private fun formatMarketingMetric(
        value: Double,
        format: MarketingMetricFormat,
        unavailable: Boolean,
    ): String {
        if (unavailable) return "Não mensurado"
        return when (format) {
            MarketingMetricFormat.CURRENCY -> MARKETING_CURRENCY.format(value)
            MarketingMetricFormat.INTEGER -> MARKETING_INTEGER.format(value)
            MarketingMetricFormat.DECIMAL -> MARKETING_DECIMAL.format(value)
            MarketingMetricFormat.PERCENT -> "${MARKETING_DECIMAL.format(value)}%"
            MarketingMetricFormat.RATIO -> "${MARKETING_DECIMAL.format(value)}x"
        }
    }

    private fun showSalesOverview() {
        currentScreen = SCREEN_SALES
        currentSalesChannel = null
        currentSaleId = null
        val root = screen()
        root.addView(back("Vendas") { showDashboard() })
        root.addView(header("Vendas", "Escolha uma origem.\nA notificação abre direto na venda."))
        root.addView(sectionTitle("Origens"))
        root.addView(salesChannelRow(SalesChannel.ONLINE, SalesChannel.PDV))
        root.addView(salesChannelRow(SalesChannel.SHOPEE, SalesChannel.TIKTOK))
        root.addView(salesChannelCard(SalesChannel.MERCADO_LIVRE), LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) })
        root.addView(
            card(
                "Atendimento Shopee",
                "Leia e responda avaliações de produtos.",
                R.drawable.ic_star_outline,
                MdvPalette.Tone.SHOPEE,
            ) { showShopeeSupport() },
        )
        root.addView(sectionTitle("Avisos neste celular"))
        val pushCard = sectionCard()

        val pushStatus = text(
            if (hasSalesNotificationPermission()) {
                "✓ Notificações automáticas autorizadas neste celular."
            } else {
                "Autorize as notificações para receber novas vendas com o aplicativo fechado."
            },
            14,
            if (hasSalesNotificationPermission()) pal.success else pal.danger,
        )
        pushCard.addView(pushStatus)
        if (!hasSalesNotificationPermission()) {
            pushCard.addView(primaryButton("Ativar notificações de vendas") {
                requestSalesNotificationPermission()
            })
        }
        pushCard.addView(button("Atualizar registro deste celular") {
            pushStatus.text = "Registrando este celular…"
            PushRegistration.refresh(applicationContext) { result ->
                runOnUiThread {
                    pushStatus.text = result.fold(
                        onSuccess = { "✓ Celular registrado para receber novas vendas." },
                        onFailure = { it.message ?: "Não foi possível registrar este celular." },
                    )
                }
            }
        })
        pushCard.addView(button("Configurar som das vendas") { showSalesSoundSettings() })
        root.addView(pushCard)
        showContent(root)
    }

    private fun showShopeeSupport() {
        currentScreen = SCREEN_SHOPEE_SUPPORT
        currentShopeeConversationId = ""
        currentShopeeBuyerId = ""
        currentShopeeBuyerName = ""
        val root = screen()
        root.addView(back("Atendimento Shopee") { showSalesOverview() })
        root.addView(header("Atendimento Shopee", "Respostas pela integração oficial da loja.", pal.shopee))
        root.addView(card(
            "Avaliações dos produtos",
            "Estrelas, comentários e resposta da loja.",
            R.drawable.ic_star_outline,
            MdvPalette.Tone.SHOPEE,
        ) {
            showShopeeProductReviews()
        })
        val shopeeInfo = sectionCard("Bom saber")
        // shopee-token-keeper-v1: a Shopee fechou a API de chat para apps de terceiros em 18/11/2024.
        shopeeInfo.addView(text("Chat da Shopee indisponível pela API desde 2024.", 14, pal.muted))
        shopeeInfo.addView(text("Responda os compradores pelo app ou Central do Vendedor da Shopee.", 14, pal.muted))
        shopeeInfo.addView(
            text(
                "Avaliar comprador: abra uma venda Shopee concluída.\nO app copia o texto padrão e abre os pedidos concluídos.",
                14,
                pal.muted,
            ),
        )
        root.addView(shopeeInfo)
        showContent(root)
    }

    private fun showShopeeProductReviews() {
        currentScreen = SCREEN_SHOPEE_REVIEWS
        val root = screen()
        root.addView(back("Avaliações Shopee") { showShopeeSupport() })
        root.addView(header("Avaliações dos produtos", null, pal.shopee))
        val status = text("Carregando avaliações…", 15, pal.muted)
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(button("Atualizar avaliações") { showShopeeProductReviews() })
        root.addView(status)
        root.addView(list)
        showContent(root)
        runAsync {
            val result = VpsApiClient(token.orEmpty()).get("/admin/shopee/product-reviews?page_size=50")
            runOnUiThread {
                result.fold(
                    onSuccess = { body ->
                        runCatching { ShopeeProductReview.parseList(body) }.fold(
                            onSuccess = { reviews ->
                                status.text = if (reviews.isEmpty()) "Nenhuma avaliação retornada pela Shopee."
                                else "${reviews.size} avaliação(ões) • ${reviews.count { !it.answered }} sem resposta"
                                list.removeAllViews()
                                reviews.forEach { list.addView(shopeeReviewCard(it, status)) }
                            },
                            onFailure = { status.text = it.message ?: "Resposta de avaliações inválida." },
                        )
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Falha ao carregar avaliações.") },
                )
            }
        }
    }

    private fun shopeeReviewCard(review: ShopeeProductReview, pageStatus: TextView) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(8))
        surface(pal.surface)
        addView(
            chipRow(
                chip("${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}", if (review.rating >= 4) MdvPalette.Tone.SUCCESS else if (review.rating == 3) MdvPalette.Tone.WARNING else MdvPalette.Tone.DANGER),
                chip(if (review.answered) "Respondida" else "Sem resposta", if (review.answered) MdvPalette.Tone.NEUTRAL else MdvPalette.Tone.SHOPEE),
            ),
        )
        addView(text(review.buyerName, 17, pal.text))
        addView(text(review.itemName, 14, green))
        if (review.modelName.isNotBlank()) addView(text(review.modelName, 14, pal.muted))
        addView(text(review.comment.ifBlank { "O comprador avaliou sem escrever comentário." }, 16, pal.text))
        if (review.orderSn.isNotBlank()) addView(text("Pedido #${review.orderSn}", 13, pal.subtle))
        if (review.answered) {
            addView(saleDetailSection("Resposta da loja", review.reply))
        } else {
            val response = field("Digite a resposta da loja").apply {
                minLines = 2
                maxLines = 6
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            }
            addView(response)
            val send = button("Responder avaliação") {}
            send.setOnClickListener {
                val replyText = response.text.toString().trim()
                if (replyText.isBlank()) {
                    response.error = "Digite a resposta."
                    return@setOnClickListener
                }
                send.isEnabled = false
                pageStatus.text = "Enviando resposta para ${review.buyerName}…"
                runAsync {
                    val result = VpsApiClient(token.orEmpty()).post(
                        "/admin/shopee/product-reviews/${review.commentId}/reply",
                        JSONObject().put("text", replyText),
                    )
                    runOnUiThread {
                        result.fold(
                            onSuccess = {
                                Toast.makeText(this@MainActivity, "Resposta publicada na Shopee.", Toast.LENGTH_LONG).show()
                                showShopeeProductReviews()
                            },
                            onFailure = {
                                send.isEnabled = true
                                handleProtectedApiFailure(it, pageStatus, "Falha ao responder avaliação.")
                            },
                        )
                    }
                }
            }
            addView(send)
        }
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun showSalesSoundSettings() {
        currentScreen = SCREEN_SALES_SOUND
        currentSalesChannel = null
        currentSaleId = null
        val config = SalesSoundSettings.load(applicationContext)
        val root = screen()
        root.addView(back("Som das vendas") { showSalesOverview() })
        root.addView(header("Som das notificações", "Áudio, volume e horário."))
        val soundCard = sectionCard("Som")
        root.addView(soundCard)
        val volumeCard = sectionCard("Volume")
        val scheduleCard = sectionCard("Horário")
        soundCard.addView(CheckBox(this).apply {
            text = "Tocar som ao receber nova venda"
            isChecked = config.enabled
            setOnCheckedChangeListener { _, checked ->
                SalesSoundSettings.setEnabled(applicationContext, checked)
            }
        })
        soundCard.addView(
            text(
                "Som selecionado: ${SalesSoundSettings.selectedSoundLabel(applicationContext, config)}",
                16,
                pal.text,
            ),
        )
        soundCard.addView(button("Escolher toque do sistema") { openSystemSoundPicker() })
        soundCard.addView(button("Importar arquivo de áudio") { openCustomSoundPicker() })

        val volumeLabel = text("Volume: ${config.volumePercent}%", 16, pal.muted)
        root.addView(volumeCard)
        volumeCard.addView(volumeLabel)
        volumeCard.addView(SeekBar(this).apply {
            max = 100
            progress = config.volumePercent
            contentDescription = "Volume do som de vendas"
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                    volumeLabel.text = "Volume: $progress%"
                    if (fromUser) SalesSoundSettings.setVolume(applicationContext, progress)
                }

                override fun onStartTrackingTouch(seekBar: SeekBar?) = Unit
                override fun onStopTrackingTouch(seekBar: SeekBar?) = Unit
            })
        })

        root.addView(scheduleCard)
        scheduleCard.addView(CheckBox(this).apply {
            text = "Tocar somente no horário programado"
            isChecked = config.scheduleEnabled
            setOnCheckedChangeListener { _, checked ->
                SalesSoundSettings.setScheduleEnabled(applicationContext, checked)
                showSalesSoundSettings()
            }
        })
        if (config.scheduleEnabled) {
            scheduleCard.addView(
                button("Início: ${SalesSoundSettings.formatMinutes(config.startMinutes)}") {
                    chooseSalesSoundTime(isStart = true)
                },
            )
            scheduleCard.addView(
                button("Fim: ${SalesSoundSettings.formatMinutes(config.endMinutes)}") {
                    chooseSalesSoundTime(isStart = false)
                },
            )
            scheduleCard.addView(
                text(
                    "Se o horário final for menor que o inicial, o período atravessa a meia-noite.",
                    13,
                    pal.subtle,
                ),
            )
        }
        root.addView(primaryButton("Testar som agora") {
            val played = SalesSoundSettings.play(applicationContext, ignoreSchedule = true)
            Toast.makeText(
                this,
                if (played) "Reproduzindo o som configurado." else "Ative o som e escolha um volume maior que zero.",
                Toast.LENGTH_SHORT,
            ).show()
        })
        root.addView(
            text(
                "O volume definido é relativo ao volume de notificações do aparelho. O modo silencioso e o Não Perturbe continuam sendo respeitados.",
                13,
                pal.subtle,
            ),
        )
        showContent(root)
    }

    @Suppress("DEPRECATION")
    private fun openSystemSoundPicker() {
        val config = SalesSoundSettings.load(applicationContext)
        val currentUri = config.systemSoundUri.takeIf(String::isNotBlank)?.let(Uri::parse)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        startActivityForResult(
            Intent(RingtoneManager.ACTION_RINGTONE_PICKER).apply {
                putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_NOTIFICATION)
                putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Escolher som da venda")
                putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, currentUri)
            },
            REQUEST_SALES_SYSTEM_SOUND,
        )
    }

    @Suppress("DEPRECATION")
    private fun openCustomSoundPicker() {
        startActivityForResult(
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "audio/*"
            },
            REQUEST_SALES_CUSTOM_SOUND,
        )
    }

    private fun chooseSalesSoundTime(isStart: Boolean) {
        val config = SalesSoundSettings.load(applicationContext)
        val currentMinutes = if (isStart) config.startMinutes else config.endMinutes
        TimePickerDialog(
            this,
            { _, hour, minute ->
                val selected = hour * 60 + minute
                SalesSoundSettings.setSchedule(
                    applicationContext,
                    if (isStart) selected else config.startMinutes,
                    if (isStart) config.endMinutes else selected,
                )
                showSalesSoundSettings()
            },
            currentMinutes / 60,
            currentMinutes % 60,
            true,
        ).show()
    }

    private fun salesChannelRow(left: SalesChannel, right: SalesChannel) =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            weightSum = 2f
            addView(salesChannelCard(left), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply {
                marginEnd = dp(6)
                bottomMargin = dp(12)
            })
            addView(salesChannelCard(right), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply {
                marginStart = dp(6)
                bottomMargin = dp(12)
            })
        }

    private fun salesChannelCard(channel: SalesChannel) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(14), dp(14), dp(12))
        minimumHeight = dp(132)
        contentDescription = "Abrir vendas ${channel.label}"
        clickableSurface(pal.surface, 18) {
            currentSalesFilter = defaultSalesFilter(channel)
            showSalesList(channel)
        }
        val pending = SalesCache.pendingIds(applicationContext, channel).size
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(
                    ImageView(this@MainActivity).apply {
                        setImageResource(if (channel == SalesChannel.PDV) R.drawable.ic_cash_register else R.drawable.ic_cart_outline)
                        imageTintList = ColorStateList.valueOf(salesChannelColor(channel))
                        background = MdvShapes.rounded(pal.surfaceVariant, dp(12).toFloat())
                        setPadding(dp(9), dp(9), dp(9), dp(9))
                    },
                    LinearLayout.LayoutParams(dp(40), dp(40)),
                )
                addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 1, 1f))
                if (pending > 0) addView(chip("$pending nova(s)", MdvPalette.Tone.DANGER).apply {
                    (layoutParams as LinearLayout.LayoutParams).marginEnd = 0
                })
            },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            },
        )
        addView(text(channel.label, 18, salesChannelColor(channel)).apply { setPadding(0, 0, 0, dp(2)) })
        addView(text(channel.subtitle, 13, pal.muted).apply { setPadding(0, 0, 0, 0) })
    }

    private fun defaultSalesFilter(channel: SalesChannel): SaleStatusGroup =
        if (channel == SalesChannel.PDV || channel == SalesChannel.ONLINE) {
            SaleStatusGroup.ALL
        } else {
            SaleStatusGroup.TO_SHIP
        }

    private fun salesChannelColor(channel: SalesChannel): Int = when (channel) {
        SalesChannel.ONLINE -> pal.info
        SalesChannel.PDV -> green
        SalesChannel.SHOPEE -> pal.shopee
        SalesChannel.TIKTOK -> if (pal.isDark) Color.rgb(37, 244, 238) else Color.rgb(15, 23, 42)
        SalesChannel.MERCADO_LIVRE -> Color.rgb(133, 100, 4).takeUnless { pal.isDark } ?: Color.rgb(255, 230, 0)
    }

    private fun showSalesList(channel: SalesChannel) {
        currentScreen = SCREEN_SALES_LIST
        currentSalesChannel = channel
        currentSaleId = null
        val root = screen()
        root.addView(back("Vendas ${channel.label}") { showSalesOverview() })
        root.addView(header(channel.label, channel.subtitle, salesChannelColor(channel)))
        val status = text("Abrindo vendas salvas…", 14, pal.muted)
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val filters = SaleStatusGroup.entries
        val filterSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                filters.map { it.label },
            )
            setSelection(filters.indexOf(currentSalesFilter).coerceAtLeast(0))
        }
        val filterCard = sectionCard("Filtrar por situação")
        filterCard.addView(filterSpinner)
        filterCard.addView(button("Atualizar tudo") {
            refreshAllSales(channel, currentSalesFilter, status, list)
        })
        filterCard.addView(status)
        root.addView(filterCard)
        root.addView(list)
        showContent(root)
        filterSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                currentSalesFilter = filters[position]
                renderCachedSales(channel, currentSalesFilter, status, list)
                syncPendingSales(channel, currentSalesFilter, status, list)
            }

            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        refreshAllSales(channel, currentSalesFilter, status, list)
    }

    private fun renderCachedSales(
        channel: SalesChannel,
        filter: SaleStatusGroup,
        status: TextView,
        list: LinearLayout,
    ) {
        val sales = SalesCache.load(applicationContext, channel)
        val filtered = sales.filter(filter::accepts)
        list.removeAllViews()
        status.text = when {
            !SalesCache.isInitialized(applicationContext, channel) ->
                "Preparando o primeiro carregamento…"
            filtered.isEmpty() && sales.isEmpty() ->
                "Nenhuma venda salva nesta origem."
            filtered.isEmpty() ->
                "Nenhuma venda em “${filter.label}”."
            filter == SaleStatusGroup.ALL ->
                "${filtered.size} venda(s) salva(s) • novas entram automaticamente"
            else ->
                "${filtered.size} de ${sales.size} venda(s) em “${filter.label}” • atualização automática"
        }
        filtered.forEach { sale -> list.addView(saleListCard(sale)) }
    }

    private fun refreshAllSales(
        channel: SalesChannel,
        filter: SaleStatusGroup,
        status: TextView,
        list: LinearLayout,
    ) {
        if (!syncingSalesChannels.add(channel)) return
        status.text = "Atualizando todas as vendas…"
        runAsync {
            val response = VpsApiClient(token.orEmpty()).get(
                "/admin/mobile-sales?channel=${channel.apiKey}&limit=100",
            )
            runOnUiThread {
                syncingSalesChannels.remove(channel)
                if (channel != currentSalesChannel) return@runOnUiThread
                response.fold(
                    onSuccess = { body ->
                        runCatching { SalesCache.replace(applicationContext, channel, body) }.fold(
                            onSuccess = { sales ->
                                val refreshedIds = sales.mapTo(mutableSetOf(), SaleSummary::externalId)
                                SalesCache.pendingIds(applicationContext, channel)
                                    .filter(refreshedIds::contains)
                                    .forEach { SalesCache.resolvePending(applicationContext, channel, it) }
                                renderCachedSales(channel, currentSalesFilter, status, list)
                                if (filter == currentSalesFilter) {
                                    Toast.makeText(this, "Vendas atualizadas.", Toast.LENGTH_SHORT).show()
                                }
                                syncPendingSales(channel, currentSalesFilter, status, list)
                            },
                            onFailure = {
                                status.text = it.message ?: "Resposta de vendas inválida."
                            },
                        )
                    },
                    onFailure = {
                        handleProtectedApiFailure(it, status, "Falha ao carregar as vendas.")
                    },
                )
            }
        }
    }

    private fun syncPendingSales(
        channel: SalesChannel,
        filter: SaleStatusGroup,
        status: TextView,
        list: LinearLayout,
    ) {
        if (!SalesCache.isInitialized(applicationContext, channel)) {
            refreshAllSales(channel, filter, status, list)
            return
        }
        val pendingIds = SalesCache.pendingIds(applicationContext, channel)
        if (pendingIds.isEmpty() || !syncingSalesChannels.add(channel)) return
        status.text = "Incluindo ${pendingIds.size} nova(s) venda(s)…"
        runAsync {
            val client = VpsApiClient(token.orEmpty())
            pendingIds.forEach { saleId ->
                val encodedSaleId = URLEncoder.encode(saleId, "UTF-8")
                client.get("/admin/mobile-sales/${channel.apiKey}/$encodedSaleId")
                    .onSuccess { body ->
                        SalesCache.upsertSingle(applicationContext, channel, body)
                        SalesCache.resolvePending(applicationContext, channel, saleId)
                    }
            }
            runOnUiThread {
                syncingSalesChannels.remove(channel)
                if (channel == currentSalesChannel && filter == currentSalesFilter) {
                    renderCachedSales(channel, filter, status, list)
                }
            }
        }
    }

    private fun saleListCard(sale: SaleSummary) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(8))
        contentDescription = "Abrir venda ${sale.shortId}"
        clickableSurface(pal.surface) { showSaleDetails(sale) }
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(
                    text(sale.customerName, 17, pal.text).apply {
                        setPadding(0, 0, 0, 0)
                        maxLines = 1
                        ellipsize = android.text.TextUtils.TruncateAt.END
                    },
                    LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                )
                addView(text(sale.formattedTotal, 17, green).apply {
                    setPadding(dp(8), 0, 0, 0)
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                })
            },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(4)
            },
        )
        addView(text("#${sale.shortId}  •  ${formatSaleDate(sale.occurredAt)}", 13, pal.muted).apply { setPadding(0, 0, 0, dp(8)) })
        val itemSummary = sale.items.take(2).joinToString("\n") {
            "${it.quantity}x ${it.name}${it.sku.takeIf(String::isNotBlank)?.let { sku -> " • $sku" }.orEmpty()}"
        }
        if (itemSummary.isNotBlank()) addView(text(itemSummary, 14, pal.text))
        addView(chipRow(chip("${sale.localizedStatus}  ›", saleStatusTone(sale.statusGroup))))
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun saleStatusTone(group: SaleStatusGroup): MdvPalette.Tone = when (group) {
        SaleStatusGroup.NEW -> MdvPalette.Tone.INFO
        SaleStatusGroup.TO_SHIP -> MdvPalette.Tone.WARNING
        SaleStatusGroup.READY_TO_SEND -> MdvPalette.Tone.VIOLET
        SaleStatusGroup.SHIPPED -> MdvPalette.Tone.INFO
        SaleStatusGroup.COMPLETED -> MdvPalette.Tone.SUCCESS
        SaleStatusGroup.CANCELLED, SaleStatusGroup.RETURNS -> MdvPalette.Tone.DANGER
        else -> MdvPalette.Tone.NEUTRAL
    }

    private fun showSaleDetailsFromApi(channel: SalesChannel, saleId: String) {
        currentScreen = SCREEN_SALES_DETAIL
        currentSalesChannel = channel
        currentSaleId = saleId
        val root = screen()
        root.addView(back("Detalhes da venda") { showSalesList(channel) })
        val status = text("Carregando a venda #${saleId.take(12).uppercase()}…", 16, pal.muted)
        root.addView(status)
        showContent(root)

        runAsync {
            val encodedSaleId = URLEncoder.encode(saleId, "UTF-8")
            val response = VpsApiClient(token.orEmpty()).get(
                "/admin/mobile-sales/${channel.apiKey}/$encodedSaleId",
            )
            runOnUiThread {
                response.fold(
                    onSuccess = { body ->
                        runCatching { SaleSummary.parseSingle(body) }.fold(
                            onSuccess = { sale ->
                                SalesCache.upsertSingle(applicationContext, channel, body)
                                SalesCache.resolvePending(applicationContext, channel, saleId)
                                showSaleDetails(sale)
                            },
                            onFailure = { status.text = it.message ?: "Detalhes inválidos." },
                        )
                    },
                    onFailure = {
                        handleProtectedApiFailure(it, status, "Falha ao carregar a venda.")
                    },
                )
            }
        }
    }

    private fun showSaleDetails(sale: SaleSummary) {
        currentScreen = SCREEN_SALES_DETAIL
        currentSalesChannel = sale.channel
        currentSaleId = sale.externalId
        val root = screen()
        root.addView(back("Detalhes da venda") { showSalesList(sale.channel) })
        val hero = sectionCard()
        hero.addView(chipRow(
            chip(sale.channel.label, MdvPalette.Tone.NEUTRAL).apply { setTextColor(salesChannelColor(sale.channel)) },
            chip(sale.localizedStatus, saleStatusTone(sale.statusGroup)),
        ))
        hero.addView(text(sale.formattedTotal, 32, green))
        hero.addView(text("Venda #${sale.shortId}", 18, pal.text))
        hero.addView(text(formatSaleDate(sale.occurredAt), 15, pal.muted))
        root.addView(hero)
        root.addView(saleDetailSection("Status", sale.localizedStatus))
        root.addView(saleDetailSection("Cliente", buildString {
            append(sale.customerName)
            if (sale.customerPhone.isNotBlank()) append("\n").append(sale.customerPhone)
            if (sale.customerEmail.isNotBlank()) append("\n").append(sale.customerEmail)
        }))
        root.addView(saleDetailSection("Pagamento", sale.formattedPayment))
        if (sale.trackingNumber.isNotBlank()) {
            root.addView(saleDetailSection("Rastreamento", sale.trackingNumber))
        }
        if (sale.deliveryType.isNotBlank() || sale.shippingAddress.isNotBlank()) {
            root.addView(
                saleDetailSection(
                    "Entrega",
                    listOf(sale.localizedDeliveryType, sale.shippingAddress)
                        .filter(String::isNotBlank)
                        .joinToString("\n"),
                ),
            )
        }
        root.addView(sectionTitle("Itens"))
        if (sale.items.isEmpty()) {
            root.addView(text("A origem não retornou os itens desta venda.", 14, pal.muted))
        } else {
            sale.items.forEach { item ->
                root.addView(
                    saleDetailSection(
                        "${item.quantity}x ${item.name}",
                        buildString {
                            if (item.variation.isNotBlank()) append(item.variation).append("\n")
                            if (item.sku.isNotBlank()) append("SKU: ").append(item.sku).append("\n")
                            append(formatMoneyCents(item.totalCents, sale.currency))
                        },
                    ),
                )
            }
        }
        if (sale.notes.isNotBlank()) root.addView(saleDetailSection("Observações", sale.notes))
        if (sale.channel == SalesChannel.PDV) {
            root.addView(signedWarrantySection(sale))
        }
        if (sale.channel == SalesChannel.SHOPEE && sale.statusGroup == SaleStatusGroup.COMPLETED) {
            root.addView(shopeeBuyerRatingSection(sale))
        }
        showContent(root)
    }

    private fun shopeeBuyerRatingSection(sale: SaleSummary) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(8))
        surface(pal.shopeeContainer)
        addView(text("Avaliar comprador na Shopee", 18, pal.shopee))
        addView(
            text(
                "A Shopee não informa pela API se esta avaliação está pendente. O botão copia o texto e abre os pedidos concluídos para você escolher as estrelas e colar.",
                14,
                pal.muted,
            ),
        )
        val template = field("Texto padrão da avaliação").apply {
            minLines = 3
            maxLines = 7
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            setText(sessionPreferences.getString(SHOPEE_BUYER_RATING_TEMPLATE_KEY, DEFAULT_SHOPEE_BUYER_RATING_TEMPLATE))
        }
        addView(template)
        addView(button("Salvar texto padrão") {
            val value = template.text.toString().trim()
            if (value.isBlank()) template.error = "Digite o texto da avaliação."
            else {
                sessionPreferences.edit().putString(SHOPEE_BUYER_RATING_TEMPLATE_KEY, value).apply()
                Toast.makeText(this@MainActivity, "Texto padrão salvo.", Toast.LENGTH_SHORT).show()
            }
        })
        addView(primaryButton("Copiar texto e abrir Shopee") {
            val value = template.text.toString().trim()
            if (value.isBlank()) {
                template.error = "Digite o texto da avaliação."
                return@primaryButton
            }
            sessionPreferences.edit().putString(SHOPEE_BUYER_RATING_TEMPLATE_KEY, value).apply()
            getSystemService(ClipboardManager::class.java)
                ?.setPrimaryClip(ClipData.newPlainText("Avaliação do comprador", value))
            Toast.makeText(
                this@MainActivity,
                "Texto copiado. Escolha o pedido #${sale.shortId} e cole na avaliação.",
                Toast.LENGTH_LONG,
            ).show()
            openUrl(SHOPEE_COMPLETED_ORDERS_URL)
        })
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun signedWarrantySection(sale: SaleSummary) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(8))
        surface(pal.successContainer)
        addView(text("Termo de garantia assinado", 18, pal.success))
        val status = text("Consultando documento da venda #${sale.shortId}…", 14, pal.muted)
        addView(status)
        val captureButton = button("Fotografar termo assinado") {
            ensureCameraPermission(status) {
                launchSignedWarrantyCamera(sale, status)
            }
        }
        addView(captureButton)
        loadSignedWarrantyStatus(sale, status, captureButton)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun loadSignedWarrantyStatus(
        sale: SaleSummary,
        status: TextView,
        captureButton: Button,
    ) {
        runAsync {
            val encodedSaleId = URLEncoder.encode(sale.externalId, "UTF-8")
            val result = VpsApiClient(token.orEmpty()).get("/sales/$encodedSaleId/signed-warranty")
            runOnUiThread {
                result.fold(
                    onSuccess = { body ->
                        val active = runCatching {
                            JSONObject(body).optJSONObject("active")
                        }.getOrNull()
                        if (active != null) {
                            val version = active.optInt("version_number", 1)
                            status.text = "Termo digitalizado e arquivado • versão $version"
                            captureButton.text = "Substituir foto do termo"
                        } else {
                            status.text = "Pendente: fotografe o termo assinado pelo cliente."
                            captureButton.text = "Fotografar termo assinado"
                        }
                    },
                    onFailure = {
                        status.text = it.message ?: "Não foi possível consultar o termo."
                    },
                )
            }
        }
    }

    private fun launchSignedWarrantyCamera(sale: SaleSummary, status: TextView) {
        val photoDirectory = File(cacheDir, "signed-warranty").apply { mkdirs() }
        val photo = File(photoDirectory, "termo-${sale.shortId}-${System.currentTimeMillis()}.jpg")
        val photoUri = FileProvider.getUriForFile(this, "$packageName.files", photo)
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
            clipData = ClipData.newRawUri("Termo de garantia", photoUri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        if (intent.resolveActivity(packageManager) == null) {
            status.text = "Nenhum aplicativo de câmera foi encontrado."
            return
        }
        pendingWarrantyPhotoFile?.delete()
        pendingWarrantyPhotoFile = photo
        pendingWarrantySale = sale
        status.text = "Fotografe o termo inteiro e confirme a imagem."
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQUEST_SIGNED_WARRANTY_PHOTO)
    }

    private fun uploadSignedWarrantyPhoto(sale: SaleSummary, photo: File) {
        val root = screen()
        root.addView(back("Detalhes da venda") { showSaleDetails(sale) })
        root.addView(header("Enviando termo assinado"))
        val status = text(
            "Enviando a foto e gerando o PDF da venda #${sale.shortId}…",
            16,
            pal.muted,
        )
        root.addView(status)
        showContent(root)
        runAsync {
            val encodedSaleId = URLEncoder.encode(sale.externalId, "UTF-8")
            val result = VpsApiClient(token.orEmpty()).uploadFile(
                "/admin/sales/$encodedSaleId/signed-warranty",
                "file",
                photo,
                "termo-garantia-${sale.shortId}.jpg",
            )
            photo.delete()
            runOnUiThread {
                pendingWarrantyPhotoFile = null
                pendingWarrantySale = null
                result.fold(
                    onSuccess = {
                        Toast.makeText(
                            this,
                            "Termo assinado digitalizado com sucesso.",
                            Toast.LENGTH_LONG,
                        ).show()
                        showSaleDetails(sale)
                    },
                    onFailure = {
                        status.text = it.message ?: "Não foi possível enviar o termo assinado."
                        root.addView(button("Voltar para a venda") { showSaleDetails(sale) })
                    },
                )
            }
        }
    }

    private fun saleDetailSection(title: String, value: String) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(6))
        surface(pal.surface)
        addView(text(title, 13, pal.subtle).apply { setPadding(0, 0, 0, dp(4)) })
        addView(text(value.ifBlank { "Não informado" }, 16, pal.text))
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) }
    }

    private fun formatSaleDate(value: String): String = runCatching {
        DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")
            .withZone(ZoneId.of("America/Sao_Paulo"))
            .format(Instant.parse(value))
    }.getOrElse { value.ifBlank { "Data não informada" } }

    private fun formatMoneyCents(cents: Long, currency: String): String =
        runCatching {
            java.text.NumberFormat.getCurrencyInstance(java.util.Locale("pt", "BR")).apply {
                this.currency = java.util.Currency.getInstance(currency.ifBlank { "BRL" })
            }.format(cents / 100.0)
        }.getOrElse { "R$ %.2f".format(cents / 100.0) }

    private fun handleSaleIntent(sourceIntent: Intent): Boolean {
        if (!sourceIntent.getBooleanExtra(SalesNotificationContract.EXTRA_OPEN_SALE, false)) {
            return false
        }
        val channel = SalesChannel.fromApiKey(
            sourceIntent.getStringExtra(SalesNotificationContract.EXTRA_SALES_CHANNEL),
        )
        val saleId = sourceIntent.getStringExtra(SalesNotificationContract.EXTRA_SALE_ID).orEmpty()
        sourceIntent.removeExtra(SalesNotificationContract.EXTRA_OPEN_SALE)
        if (channel == null || saleId.isBlank()) return false
        showSaleDetailsFromApi(channel, saleId)
        return true
    }

    private fun showPermissions() {
        currentScreen = SCREEN_PERMISSIONS
        val root = screen()
        root.addView(back("Permissões do celular") { showDashboard() })
        root.addView(header("Permissões do celular", "Só o necessário para ler códigos e imprimir."))

        val cameraGranted = hasCameraPermission()
        root.addView(permissionCard("Câmera", cameraGranted, "Leitura de QR, EAN, Code 128 e Code 39."))
        if (!cameraGranted) root.addView(primaryButton("Permitir câmera") {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), REQUEST_CAMERA)
        })

        val bluetoothGranted = hasBluetoothPermission()
        val bluetoothEnabled = getSystemService(BluetoothManager::class.java)?.adapter?.isEnabled == true
        root.addView(
            permissionCard(
                "Bluetooth",
                bluetoothGranted && bluetoothEnabled,
                "Conexão com a P50 ou com impressoras térmicas genéricas já pareadas.",
            ),
        )
        if (!bluetoothGranted && Build.VERSION.SDK_INT >= 31) root.addView(button("Permitir dispositivos próximos") {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), REQUEST_BLUETOOTH)
        })
        if (bluetoothGranted && !bluetoothEnabled) root.addView(button("Ativar Bluetooth") {
            if (hasBluetoothPermission()) {
                requestEnableBluetooth()
            } else if (Build.VERSION.SDK_INT >= 31) {
                requestPermissions(
                    arrayOf(Manifest.permission.BLUETOOTH_CONNECT),
                    REQUEST_BLUETOOTH,
                )
            }
        })

        val notificationsGranted = hasSalesNotificationPermission()
        root.addView(
            permissionCard(
                "Notificações de vendas",
                notificationsGranted,
                "Avisos imediatos de novas vendas Online, PDV, Shopee e TikTok.",
            ),
        )
        if (!notificationsGranted && Build.VERSION.SDK_INT >= 33) {
            root.addView(button("Permitir notificações de vendas") {
                requestSalesNotificationPermission()
            })
        }

        root.addView(text("O app não precisa acessar fotos, arquivos, localização, contatos ou telefone.", 14, pal.muted).apply {
            setPadding(dp(4), dp(4), 0, dp(12))
        })
        root.addView(button("Abrir configurações do aplicativo") { openAppSettings() })
        showContent(root)
    }

    private fun showStockLocations() {
        currentScreen = SCREEN_STOCK
        currentStockLocationId = null
        currentStockLocationName = null
        currentTransferLines = emptyList()
        currentTransferTargetId = null
        stockTransferFromSearch = false
        val root = screen()
        root.addView(back("Movimentar estoque") { showDashboard() })
        root.addView(header("Movimentar estoque", "Caixas, produtos e locais."))
        root.addView(
            card(
                "Transferir entre locais",
                "Novo: origem, destino e vários itens de uma vez.",
                R.drawable.ic_swap_horizontal_bold,
            ) { showLocationTransfer() },
        )

        val scanCard = sectionCard(
            "1. Ler código de barras do produto",
            "Leia o código: o produto abre com quantidade e destino.\n" +
                "Ou pesquise por nome, SKU ou EAN.",
        )
        root.addView(scanCard)
        val productQuery = field("Nome, SKU ou EAN")
        val productStatus = text("", 14, pal.muted)
        val productResults = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        scanCard.addView(primaryButton("Ler código de barras do produto") {
            ensureCameraPermission(productStatus) {
                launchScanner { value ->
                    productQuery.setText(value)
                    searchStockProduct(value, productStatus, productResults, fromScan = true)
                }
            }
        })
        scanCard.addView(productQuery)
        scanCard.addView(button("Pesquisar produto") {
            searchStockProduct(productQuery.text.toString(), productStatus, productResults)
        })
        scanCard.addView(productStatus)
        root.addView(productResults)

        root.addView(
            card(
                "+ Criar novo local de estoque",
                "Nova caixa, prateleira ou local num depósito.",
                R.drawable.ic_plus_box_outline,
                MdvPalette.Tone.INFO,
            ) {
                showCreateStockLocationDialog(null) { created ->
                    Toast.makeText(
                        this,
                        "Local ${created.displayName} criado.",
                        Toast.LENGTH_LONG,
                    ).show()
                    if (currentScreen == SCREEN_STOCK) showStockLocations()
                }
            },
        )

        root.addView(sectionTitle("2. Transferência em lote"))
        root.addView(
            card(
                "Transferência em lote",
                "Vários produtos, cada um com sua origem, para um destino.",
                R.drawable.ic_archive_outline,
                MdvPalette.Tone.INFO,
            ) {
                currentTransferLines = emptyList()
                currentTransferTargetId = null
                showStockBatchBuilder()
            },
        )

        val boxCard = sectionCard(
            "3. Abrir uma caixa pelo QR",
            "Leia a etiqueta da caixa para escolher produtos.",
        )
        val status = text("Carregando caixas…", 14, pal.muted)
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        var loadedLocations = emptyList<StockLocationBox>()
        var locationsLoaded = false
        val locationQuery = field("Pesquisar caixa por nome ou código")
        val locationFilter = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                STOCK_LOCATION_FILTER_LABELS,
            )
        }
        val allBoxesContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        var allBoxesExpanded = false
        lateinit var allBoxesToggle: Button
        allBoxesToggle = button("▸ Todas as caixas") {
            allBoxesExpanded = !allBoxesExpanded
            allBoxesContent.visibility = if (allBoxesExpanded) View.VISIBLE else View.GONE
            val count = if (locationsLoaded) " (${loadedLocations.size})" else ""
            allBoxesToggle.text =
                "${if (allBoxesExpanded) "▾" else "▸"} Todas as caixas$count"
        }
        lateinit var renderLocations: () -> Unit
        renderLocations = {
            if (locationsLoaded) {
                val visibleLocations = filterStockLocations(
                    loadedLocations,
                    locationQuery.text.toString(),
                    locationFilter.selectedItemPosition,
                )
                list.removeAllViews()
                status.text = when {
                    loadedLocations.isEmpty() -> "Nenhuma caixa cadastrada."
                    visibleLocations.isEmpty() -> "Nenhuma caixa encontrada com este filtro."
                    visibleLocations.size == loadedLocations.size ->
                        "${loadedLocations.size} caixa(s) encontrada(s)."
                    else -> "${visibleLocations.size} de ${loadedLocations.size} caixa(s)."
                }
                allBoxesToggle.text =
                    "${if (allBoxesExpanded) "▾" else "▸"} Todas as caixas (${loadedLocations.size})"
                visibleLocations.forEach { location ->
                    list.addView(
                        card(
                            location.displayName,
                            location.description ?: "Toque para visualizar os produtos.",
                            R.drawable.ic_archive_outline,
                        ) {
                            showStockLocationContents(location.id, location.displayName)
                        },
                    )
                }
            }
        }
        locationQuery.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = renderLocations()
            override fun afterTextChanged(s: Editable?) = Unit
        })
        locationFilter.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = renderLocations()
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        boxCard.addView(button("Ler QR da caixa e selecionar produtos") {
            ensureCameraPermission(status) {
                launchScanner { value ->
                    val locationId = StockLocationBox.idFromQr(value)
                    val location = loadedLocations.firstOrNull { it.id == locationId }
                    if (location == null) {
                        status.text = "Este QR não pertence a uma caixa cadastrada."
                    } else {
                        showStockLocationContents(location.id, location.displayName)
                    }
                }
            }
        })
        boxCard.addView(status)
        boxCard.addView(allBoxesToggle)
        root.addView(boxCard)
        allBoxesContent.addView(text("Pesquise ou filtre para selecionar uma caixa:", 15, pal.muted))
        allBoxesContent.addView(locationQuery)
        allBoxesContent.addView(locationFilter)
        allBoxesContent.addView(list)
        root.addView(allBoxesContent)
        showContent(root)

        runAsync {
            VpsApiClient(token.orEmpty()).get("/stock-locations/locations").fold(
                onSuccess = { body ->
                    runCatching { StockLocationBox.parseList(body) }.fold(
                        onSuccess = { locations ->
                            runOnUiThread {
                                if (currentScreen != SCREEN_STOCK) return@runOnUiThread
                                loadedLocations = locations
                                locationsLoaded = true
                                renderLocations()
                            }
                        },
                        onFailure = { error ->
                            runOnUiThread {
                                status.text = error.message ?: "Não foi possível ler as caixas."
                            }
                        },
                    )
                },
                onFailure = { error ->
                    runOnUiThread {
                        handleProtectedApiFailure(
                            error,
                            status,
                            "Não foi possível carregar as caixas.",
                        )
                    }
                },
            )
        }
    }

    private fun searchStockProduct(
        rawQuery: String,
        status: TextView,
        results: LinearLayout,
        fromScan: Boolean = false,
    ) {
        val query = rawQuery.trim()
        if (query.isBlank()) {
            status.text = "Informe o nome, SKU ou EAN do produto."
            return
        }
        status.text = "Pesquisando produto…"
        results.removeAllViews()
        runAsync {
            val encoded = URLEncoder.encode(query, "UTF-8")
            VpsApiClient(token.orEmpty())
                .get("/products?search=$encoded&compact=true&limit=12")
                .fold(
                    onSuccess = { body ->
                        runCatching {
                            val all = ProductLabelProduct.parseList(body)
                            val exact = if (fromScan) {
                                all.firstOrNull { it.ean.trim() == query } ?: all.firstOrNull {
                                    it.sku.trim().equals(query, ignoreCase = true)
                                }
                            } else {
                                null
                            }
                            exact to all.filter { it.stockQuantity > 0 }.take(8)
                        }.fold(
                            onSuccess = { (exact, products) ->
                                runOnUiThread {
                                    if (currentScreen != SCREEN_STOCK) return@runOnUiThread
                                    if (exact != null) {
                                        if (exact.stockQuantity > 0) {
                                            loadProductStockSources(exact, status, results, autoOpen = true)
                                        } else {
                                            results.addView(stockSearchProductRow(exact, null))
                                            status.text = "${exact.name} está sem saldo em estoque para movimentar."
                                        }
                                        return@runOnUiThread
                                    }
                                    status.text = if (products.isEmpty()) {
                                        "Nenhum produto com estoque foi encontrado."
                                    } else {
                                        "Selecione o produto que deseja movimentar."
                                    }
                                    if (products.size == 1) {
                                        loadProductStockSources(products.first(), status, results, autoOpen = fromScan)
                                    } else {
                                        products.forEach { product ->
                                            results.addView(
                                                stockSearchProductRow(product) {
                                                    loadProductStockSources(product, status, results)
                                                },
                                            )
                                        }
                                    }
                                }
                            },
                            onFailure = { error ->
                                runOnUiThread {
                                    status.text = error.message ?: "Não foi possível ler os produtos."
                                }
                            },
                        )
                    },
                    onFailure = { error ->
                        runOnUiThread {
                            status.text = error.message ?: "Não foi possível pesquisar o produto."
                        }
                    },
                )
        }
    }

    private fun loadProductStockSources(
        product: ProductLabelProduct,
        status: TextView,
        results: LinearLayout,
        autoOpen: Boolean = false,
    ) {
        status.text = "Localizando ${product.name} nas caixas…"
        results.removeAllViews()
        runAsync {
            val productId = URLEncoder.encode(product.id, "UTF-8")
            VpsApiClient(token.orEmpty())
                .get("/stock-locations/products/$productId/distribution")
                .fold(
                    onSuccess = { body ->
                        runCatching {
                            StockLocationContent.parseDistribution(body, product)
                        }.fold(
                            onSuccess = { sources ->
                                runOnUiThread {
                                    if (currentScreen != SCREEN_STOCK) return@runOnUiThread
                                    // repartir-locais-v1: com a Entrada / Conferência (ou um local só, pelo leitor) abre direto para repartir
                                    val origem = StockDistribution.defaultOrigin(sources)
                                    if (origem != null && (autoOpen || StockDistribution.isEntrada(origem.locationName))) {
                                        showStockDistribute(product, sources, origem)
                                        return@runOnUiThread
                                    }
                                    results.removeAllViews()
                                    results.addView(stockSearchProductRow(product, null))
                                    results.addView(sectionTitle("Localizado em:"))
                                    status.text = if (sources.isEmpty()) {
                                        "Este produto não possui saldo disponível em nenhuma caixa."
                                    } else {
                                        "${sources.size} localização(ões) encontrada(s). Escolha de onde o produto vai sair."
                                    }
                                    sources.forEach { source ->
                                        results.addView(
                                            card(
                                                source.locationName,
                                                "Disponível: ${source.available} · físico: ${source.quantity}" +
                                                    if (source.reservedQuantity > 0) {
                                                        " • reservado: ${source.reservedQuantity}"
                                                    } else {
                                                        ""
                                                    },
                                            ) {
                                                showStockDistribute(product, sources, source)
                                            },
                                        )
                                    }
                                }
                            },
                            onFailure = { error ->
                                runOnUiThread {
                                    status.text = error.message ?: "Não foi possível ler a distribuição do produto."
                                }
                            },
                        )
                    },
                    onFailure = { error ->
                        runOnUiThread {
                            handleProtectedApiFailure(
                                error,
                                status,
                                "Não foi possível localizar o produto nas caixas.",
                            )
                        }
                    },
            )
        }
    }

    private fun showStockBatchBuilder() {
        currentScreen = SCREEN_STOCK_BATCH_BUILD
        currentStockLocationId = null
        currentStockLocationName = null
        currentTransferTargetId = null

        val selectedLines = linkedMapOf<String, StockTransferLine>().apply {
            currentTransferLines.forEach { line ->
                put(transferLineKey(line.item), line)
            }
        }
        val root = screen()
        root.addView(back("Transferência em lote") { showStockLocations() })
        root.addView(header("Transferência em lote", "Cada item com sua origem.\nTodos para um destino."))

        val query = field("Bipar EAN, digitar SKU ou nome")
        val status = text("", 14, pal.muted)
        val results = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val selectedList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        lateinit var continueButton: Button
        lateinit var renderSelected: () -> Unit
        renderSelected = {
            currentTransferLines = selectedLines.values.toList()
            selectedList.removeAllViews()
            if (selectedLines.isEmpty()) {
                selectedList.addView(
                    text(
                        "Nenhum produto na lista. Pesquise ou leia um código para adicionar.",
                        14,
                        pal.subtle,
                    ),
                )
            } else {
                selectedLines.forEach { (key, line) ->
                    selectedList.addView(
                        batchSelectionRow(
                            line = line,
                            onQuantityChanged = { quantity ->
                                selectedLines[key] = line.copy(quantity = quantity)
                                currentTransferLines = selectedLines.values.toList()
                            },
                            onRemove = {
                                selectedLines.remove(key)
                                renderSelected()
                            },
                        ),
                    )
                }
            }
            continueButton.text = "Escolher destino (${selectedLines.size})"
            continueButton.isEnabled = selectedLines.isNotEmpty()
        }
        val addSource: (StockLocationContent) -> Unit = { source ->
            val key = transferLineKey(source)
            if (selectedLines.containsKey(key)) {
                status.text =
                    "${source.productName} já está na lista com origem em ${source.locationName}."
            } else {
                selectedLines[key] = StockTransferLine(source, 1)
                status.text =
                    "${source.productName} adicionado da origem ${source.locationName}."
                query.setText("")
                results.removeAllViews()
                renderSelected()
            }
        }
        val runSearch = {
            searchBatchProduct(
                rawQuery = query.text.toString(),
                status = status,
                results = results,
                onAdd = addSource,
            )
        }

        val searchCard = sectionCard("Adicionar produto")
        root.addView(searchCard)
        searchCard.addView(query)
        searchCard.addView(button("Pesquisar produto") { runSearch() })
        searchCard.addView(button("Ler código do produto") {
            ensureCameraPermission(status) {
                launchScanner { value ->
                    query.setText(value)
                    searchBatchProduct(value, status, results, addSource)
                }
            }
        })
        searchCard.addView(status)
        root.addView(results)
        root.addView(sectionTitle("Produtos selecionados"))
        root.addView(selectedList)
        continueButton = primaryButton("Escolher destino (0)") {
            val prepared = selectedLines.values.toList()
            if (prepared.isEmpty()) {
                status.text = "Adicione pelo menos um produto."
            } else {
                currentTransferLines = prepared
                showStockBatchTransfer(prepared)
            }
        }.apply { isEnabled = false }
        root.addView(continueButton)
        renderSelected()
        showContent(root)
    }

    private fun searchBatchProduct(
        rawQuery: String,
        status: TextView,
        results: LinearLayout,
        onAdd: (StockLocationContent) -> Unit,
    ) {
        val query = rawQuery.trim()
        if (query.isBlank()) {
            status.text = "Informe o nome, SKU ou EAN do produto."
            return
        }
        status.text = "Pesquisando produto…"
        results.removeAllViews()
        runAsync {
            val encoded = URLEncoder.encode(query, "UTF-8")
            VpsApiClient(token.orEmpty())
                .get("/products?search=$encoded&compact=true&limit=12")
                .fold(
                    onSuccess = { body ->
                        runCatching {
                            ProductLabelProduct.parseList(body)
                                .filter { it.stockQuantity > 0 }
                                .take(8)
                        }.fold(
                            onSuccess = { products ->
                                runOnUiThread {
                                    if (currentScreen != SCREEN_STOCK_BATCH_BUILD) {
                                        return@runOnUiThread
                                    }
                                    status.text = if (products.isEmpty()) {
                                        "Nenhum produto com estoque foi encontrado."
                                    } else {
                                        "Selecione o produto para escolher a origem."
                                    }
                                    if (products.size == 1) {
                                        loadBatchProductSources(
                                            products.first(),
                                            status,
                                            results,
                                            onAdd,
                                        )
                                    } else {
                                        products.forEach { product ->
                                            results.addView(
                                                stockSearchProductRow(product) {
                                                    loadBatchProductSources(
                                                        product,
                                                        status,
                                                        results,
                                                        onAdd,
                                                    )
                                                },
                                            )
                                        }
                                    }
                                }
                            },
                            onFailure = { error ->
                                runOnUiThread {
                                    status.text =
                                        error.message ?: "Não foi possível ler os produtos."
                                }
                            },
                        )
                    },
                    onFailure = { error ->
                        runOnUiThread {
                            handleProtectedApiFailure(
                                error,
                                status,
                                "Não foi possível pesquisar o produto.",
                            )
                        }
                    },
                )
        }
    }

    private fun loadBatchProductSources(
        product: ProductLabelProduct,
        status: TextView,
        results: LinearLayout,
        onAdd: (StockLocationContent) -> Unit,
    ) {
        status.text = "Localizando ${product.name} nas caixas…"
        results.removeAllViews()
        runAsync {
            val productId = URLEncoder.encode(product.id, "UTF-8")
            VpsApiClient(token.orEmpty())
                .get("/stock-locations/products/$productId/distribution")
                .fold(
                    onSuccess = { body ->
                        runCatching {
                            StockLocationContent.parseDistribution(body, product)
                        }.fold(
                            onSuccess = { sources ->
                                runOnUiThread {
                                    if (currentScreen != SCREEN_STOCK_BATCH_BUILD) {
                                        return@runOnUiThread
                                    }
                                    results.removeAllViews()
                                    results.addView(stockSearchProductRow(product, null))
                                    status.text = if (sources.isEmpty()) {
                                        "Este produto não possui saldo disponível em nenhuma caixa."
                                    } else {
                                        "Escolha a caixa de origem para adicionar ao lote."
                                    }
                                    sources.forEach { source ->
                                        results.addView(
                                            card(
                                                "Adicionar de ${source.locationName}",
                                                "Disponível: ${source.available}" +
                                                    if (source.reservedQuantity > 0) {
                                                        " • reservado: ${source.reservedQuantity}"
                                                    } else {
                                                        ""
                                                    },
                                            ) { onAdd(source) },
                                        )
                                    }
                                }
                            },
                            onFailure = { error ->
                                runOnUiThread {
                                    status.text = error.message
                                        ?: "Não foi possível ler a distribuição do produto."
                                }
                            },
                        )
                    },
                    onFailure = { error ->
                        runOnUiThread {
                            handleProtectedApiFailure(
                                error,
                                status,
                                "Não foi possível localizar o produto nas caixas.",
                            )
                        }
                    },
                )
        }
    }

    private fun batchSelectionRow(
        line: StockTransferLine,
        onQuantityChanged: (Int) -> Unit,
        onRemove: () -> Unit,
    ): View {
        val quantity = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            setText(line.quantity.toString())
            gravity = Gravity.CENTER
            setSelectAllOnFocus(true)
            layoutParams = LinearLayout.LayoutParams(dp(58), dp(44))
        }
        fun updateQuantity(value: Int) {
            val next = value.coerceIn(1, line.item.available.coerceAtLeast(1))
            quantity.setText(next.toString())
            quantity.selectAll()
            onQuantityChanged(next)
        }
        quantity.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(
                value: CharSequence?,
                start: Int,
                count: Int,
                after: Int,
            ) = Unit

            override fun onTextChanged(
                value: CharSequence?,
                start: Int,
                before: Int,
                count: Int,
            ) {
                value?.toString()?.toIntOrNull()
                    ?.takeIf { it in 1..line.item.available }
                    ?.let(onQuantityChanged)
            }

            override fun afterTextChanged(value: Editable?) = Unit
        })

        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(14), dp(14), dp(6))
            surface(pal.surface)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(10) }

            addView(text(line.item.productName, 16, pal.text))
            addView(
                text(
                    "SKU: ${line.item.sku.ifBlank { "-" }}",
                    13,
                    pal.muted,
                ),
            )
            addView(chipRow(
                chip("Origem: ${line.item.locationName}", MdvPalette.Tone.NEUTRAL),
                chip("Disponível: ${line.item.available}", MdvPalette.Tone.SUCCESS),
            ))
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    addView(Button(this@MainActivity).apply {
                        text = "−"
                        contentDescription = "Diminuir quantidade de ${line.item.productName}"
                        setOnClickListener {
                            updateQuantity(
                                (quantity.text.toString().toIntOrNull() ?: 1) - 1,
                            )
                        }
                    }, LinearLayout.LayoutParams(dp(46), dp(44)))
                    addView(quantity)
                    addView(Button(this@MainActivity).apply {
                        text = "+"
                        contentDescription = "Aumentar quantidade de ${line.item.productName}"
                        setOnClickListener {
                            updateQuantity(
                                (quantity.text.toString().toIntOrNull() ?: 1) + 1,
                            )
                        }
                    }, LinearLayout.LayoutParams(dp(46), dp(44)))
                    addView(Button(this@MainActivity).apply {
                        text = "Todo estoque"
                        isAllCaps = false
                        setOnClickListener { updateQuantity(line.item.available) }
                    }, LinearLayout.LayoutParams(0, dp(44), 1f))
                },
            )
            addView(outlinedButton("Remover da lista") { onRemove() }.apply {
                (layoutParams as LinearLayout.LayoutParams).topMargin = dp(8)
            })
        }
    }

    private fun transferLineKey(item: StockLocationContent): String =
        "${item.productId}|${item.locationId}"

    private fun stockSearchProductRow(
        product: ProductLabelProduct,
        action: (() -> Unit)?,
    ): View = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(12), dp(12), dp(12), dp(12))
        surface(pal.surface)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(10) }

        val photo = ImageView(this@MainActivity).apply {
            layoutParams = LinearLayout.LayoutParams(dp(96), dp(96)).apply {
                marginEnd = dp(14)
            }
            scaleType = ImageView.ScaleType.FIT_CENTER
            setPadding(dp(4), dp(4), dp(4), dp(4))
            surface(pal.surfaceVariant, 12)
            contentDescription = "Foto de ${product.name}"
        }
        addView(photo)
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    0,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    1f,
                )
                addView(text(product.name, 16, pal.text))
                addView(text("SKU: ${product.sku.ifBlank { "-" }}", 14, pal.muted))
                if (product.ean.isNotBlank()) {
                    addView(text("EAN: ${product.ean}", 13, pal.muted))
                }
                addView(chipRow(chip("Estoque total: ${product.stockQuantity}", MdvPalette.Tone.SUCCESS)))
                if (action != null) {
                    addView(text("Toque para ver onde está  ›", 13, blue))
                }
            },
        )
        loadProductImage(product.imageUrl, photo)
        if (action != null) {
            clickableSurface(pal.surface) { action() }
        }
    }

    private fun showStockLocationContents(locationId: String, locationName: String) {
        currentScreen = SCREEN_STOCK_CONTENTS
        currentStockLocationId = locationId
        currentStockLocationName = locationName
        currentTransferLines = emptyList()
        currentTransferTargetId = null
        val root = screen()
        root.addView(back(locationName) { showStockLocations() })
        root.addView(header(locationName, "Produtos guardados nesta caixa.\nMarque e toque em Movimentar."))
        val status = text("Carregando produtos…", 14, pal.muted)
        val itemsView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val selectedItems = linkedMapOf<String, StockSelectionRow>()
        val rows = linkedMapOf<String, StockSelectionRow>()
        val moveSelected = primaryButton("Movimentar selecionados (0)") {
            val lines = selectedItems.values.mapNotNull { row ->
                val amount = row.quantity.text.toString().toIntOrNull()
                when {
                    amount == null || amount <= 0 -> {
                        status.text = "Informe uma quantidade válida para ${row.item.productName}."
                        null
                    }
                    amount > row.item.available -> {
                        status.text = "${row.item.productName}: máximo disponível ${row.item.available}."
                        null
                    }
                    else -> StockTransferLine(row.item, amount)
                }
            }
            if (lines.size == selectedItems.size && lines.isNotEmpty()) {
                showStockBatchTransfer(lines)
            } else if (selectedItems.isEmpty()) {
                status.text = "Marque pelo menos um produto para movimentar."
            }
        }.apply { isEnabled = false }
        fun refreshSelectionAction() {
            moveSelected.text = "Movimentar selecionados (${selectedItems.size})"
            moveSelected.isEnabled = selectedItems.isNotEmpty()
        }

        val selectionCard = sectionCard()
        root.addView(selectionCard)
        selectionCard.addView(status)
        selectionCard.addView(
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                addView(button("Selecionar todos") {
                    rows.values.forEach { row ->
                        if (row.item.available > 0) row.checkBox.isChecked = true
                    }
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
                addView(button("Limpar seleção") {
                    rows.values.forEach { it.checkBox.isChecked = false }
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            },
        )
        selectionCard.addView(moveSelected)
        root.addView(itemsView)
        showContent(root)

        runAsync {
            val path = "/stock-locations/locations/${URLEncoder.encode(locationId, "UTF-8")}/contents"
            VpsApiClient(token.orEmpty()).get(path).fold(
                onSuccess = { body ->
                    runCatching { StockLocationContent.parseList(body) }.fold(
                        onSuccess = { items ->
                            runOnUiThread {
                                if (
                                    currentScreen != SCREEN_STOCK_CONTENTS ||
                                    currentStockLocationId != locationId
                                ) return@runOnUiThread
                                itemsView.removeAllViews()
                                status.text = if (items.isEmpty()) {
                                    "Esta caixa está vazia."
                                } else {
                                    "${items.size} produto(s) nesta caixa."
                                }
                                items.forEach { item ->
                                    val row = stockLocationProductRow(item) { checked, selectionRow ->
                                        if (checked) {
                                            selectedItems[item.productId] = selectionRow
                                        } else {
                                            selectedItems.remove(item.productId)
                                        }
                                        refreshSelectionAction()
                                    }
                                    rows[item.productId] = row
                                    itemsView.addView(row.view)
                                }
                            }
                        },
                        onFailure = { error ->
                            runOnUiThread {
                                status.text = error.message ?: "Não foi possível ler os produtos."
                            }
                        },
                    )
                },
                onFailure = { error ->
                    runOnUiThread {
                        handleProtectedApiFailure(
                            error,
                            status,
                            "Não foi possível abrir esta caixa.",
                        )
                    }
                },
            )
        }
    }

    private data class StockSelectionRow(
        val item: StockLocationContent,
        val view: View,
        val checkBox: CheckBox,
        val quantity: EditText,
    )

    private fun stockLocationProductRow(
        item: StockLocationContent,
        onChecked: (Boolean, StockSelectionRow) -> Unit,
    ): StockSelectionRow {
        val checkBox = CheckBox(this).apply {
            isEnabled = item.available > 0
            contentDescription = "Selecionar ${item.productName}"
        }
        val quantity = field("Qtd.").apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            setText("1")
            setSelectAllOnFocus(true)
            setOnTouchListener { view, event ->
                if (event.action == MotionEvent.ACTION_UP) {
                    (view as EditText).post { view.selectAll() }
                }
                false
            }
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(dp(54), dp(44))
            isEnabled = item.available > 0
        }
        fun setQuantity(value: Int, selectItem: Boolean = false) {
            quantity.setText(value.coerceIn(1, item.available.coerceAtLeast(1)).toString())
            quantity.selectAll()
            if (selectItem && item.available > 0) checkBox.isChecked = true
        }
        val quantitySelector = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    addView(Button(this@MainActivity).apply {
                        text = "−"
                        textSize = 16f
                        contentDescription = "Diminuir quantidade de ${item.productName}"
                        isEnabled = item.available > 0
                        setPadding(0, 0, 0, 0)
                        setOnClickListener {
                            setQuantity((quantity.text.toString().toIntOrNull() ?: 1) - 1)
                        }
                    }, LinearLayout.LayoutParams(dp(42), dp(44)))
                    addView(quantity)
                    addView(Button(this@MainActivity).apply {
                        text = "+"
                        textSize = 16f
                        contentDescription = "Aumentar quantidade de ${item.productName}"
                        isEnabled = item.available > 0
                        setPadding(0, 0, 0, 0)
                        setOnClickListener {
                            setQuantity((quantity.text.toString().toIntOrNull() ?: 1) + 1)
                        }
                    }, LinearLayout.LayoutParams(dp(42), dp(44)))
                },
            )
            addView(Button(this@MainActivity).apply {
                text = "Todo estoque"
                textSize = 12f
                isAllCaps = false
                contentDescription = "Usar todo o estoque disponível de ${item.productName}"
                isEnabled = item.available > 0
                setOnClickListener { setQuantity(item.available, selectItem = true) }
            }, LinearLayout.LayoutParams(dp(138), dp(44)))
        }
        val rowView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
            surface(pal.surface)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(10)
            }

            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    )
                    addView(checkBox)
                    val photo = ImageView(this@MainActivity).apply {
                        layoutParams = LinearLayout.LayoutParams(dp(82), dp(82)).apply {
                            marginEnd = dp(12)
                        }
                        scaleType = ImageView.ScaleType.FIT_CENTER
                        setPadding(dp(4), dp(4), dp(4), dp(4))
                        surface(pal.surfaceVariant, 12)
                        contentDescription = "Foto de ${item.productName}"
                    }
                    addView(photo)
                    addView(
                        LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.VERTICAL
                            layoutParams = LinearLayout.LayoutParams(
                                0,
                                LinearLayout.LayoutParams.WRAP_CONTENT,
                                1f,
                            )
                            addView(text(item.productName, 16, pal.text))
                            addView(text("SKU: ${item.sku.ifBlank { "-" }}", 13, pal.muted))
                            addView(chipRow(chip("Disponível: ${item.available}", if (item.available > 0) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.NEUTRAL)))
                        },
                    )
                    loadProductImage(item.imageUrl, photo)
                },
            )
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(48), dp(6), 0, 0)
                    addView(
                        text("Quantidade", 13, pal.muted),
                        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                    )
                    addView(quantitySelector)
                },
            )
        }
        val selectionRow = StockSelectionRow(item, rowView, checkBox, quantity)
        checkBox.setOnCheckedChangeListener { _, checked -> onChecked(checked, selectionRow) }
        return selectionRow
    }

    private fun showStockTransfer(item: StockLocationContent) {
        showStockBatchTransfer(listOf(StockTransferLine(item, 1)))
    }

    private fun showStockBatchTransfer(lines: List<StockTransferLine>) {
        val firstItem = lines.firstOrNull()?.item ?: run {
            showStockLocations()
            return
        }
        val sourceLocationIds = lines.map { it.item.locationId }.filter { it.isNotBlank() }.toSet()
        val commonSourceLocationId = sourceLocationIds.singleOrNull()
        val sourceLocationName = if (commonSourceLocationId != null) {
            lines.firstOrNull { it.item.locationId == commonSourceLocationId }?.item?.locationName
                ?: currentStockLocationName
                ?: "Caixa"
        } else {
            "${sourceLocationIds.size} caixas"
        }
        val returnsToSearch = stockTransferFromSearch && lines.size == 1
        val returnsToSingleSource =
            !returnsToSearch &&
            commonSourceLocationId != null &&
                currentStockLocationId == commonSourceLocationId &&
                !currentStockLocationName.isNullOrBlank()
        if (sourceLocationIds.isEmpty() || lines.any { it.item.locationId.isBlank() }) {
            showStockLocations()
            return
        }

        currentScreen = SCREEN_STOCK_TRANSFER
        currentTransferLines = lines
        val root = screen()
        root.addView(back("Movimentar produtos") {
            if (returnsToSearch) {
                showStockLocations()
            } else if (returnsToSingleSource) {
                showStockLocationContents(
                    commonSourceLocationId.orEmpty(),
                    currentStockLocationName ?: sourceLocationName,
                )
            } else {
                showStockBatchBuilder()
            }
        })
        root.addView(
            header(
                "Movimentar produtos",
                if (commonSourceLocationId != null) {
                    "Origem: $sourceLocationName"
                } else {
                    "Origens: ${sourceLocationIds.size} caixas diferentes"
                },
            ),
        )

        if (lines.size == 1 && !firstItem.imageUrl.isNullOrBlank()) {
            root.addView(
                ImageView(this).apply {
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    adjustViewBounds = true
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        dp(180),
                    ).apply { bottomMargin = dp(10) }
                    loadProductImage(firstItem.imageUrl, this)
                },
            )
        }

        val quantityInputs = linkedMapOf<String, EditText>()
        lines.forEach { line ->
            root.addView(
                LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(14), dp(12), dp(12), dp(12))
                    surface(pal.surface)
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { bottomMargin = dp(8) }
                    addView(
                        LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.VERTICAL
                            layoutParams = LinearLayout.LayoutParams(
                                0,
                                LinearLayout.LayoutParams.WRAP_CONTENT,
                                1f,
                            )
                            addView(text(line.item.productName, 15, pal.text))
                            addView(
                                text(
                                    "SKU: ${line.item.sku.ifBlank { "-" }}\norigem: ${line.item.locationName} · disponível: ${line.item.available}",
                                    13,
                                    pal.muted,
                                ),
                            )
                        },
                    )
                    val input = field("Qtd.").apply {
                        inputType = InputType.TYPE_CLASS_NUMBER
                        setText(line.quantity.toString())
                        setSelectAllOnFocus(true)
                        layoutParams = LinearLayout.LayoutParams(
                            dp(82),
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        )
                    }
                    quantityInputs[transferLineKey(line.item)] = input
                    addView(input)
                },
            )
        }
        val reason = field("Motivo (opcional)").apply {
            setText("Movimentação pelo aplicativo Android")
        }
        val status = text("Carregando caixas de destino…", 16, pal.muted)
        // lote-destino-v1 (14/12/2026, dono: "estou clicando no confirmar movimentação e não acontece nada"): o aviso saía
        // cinza e pequeno, igual ao texto de ajuda; agora sai colorido, com Toast, e a tela sobe até o Destino.
        val say: (String, MdvPalette.Tone) -> Unit = { message, tone ->
            status.text = message
            status.setTextColor(pal.accent(tone))
        }
        val selectedTarget = text("Destino: selecione uma caixa", 16, pal.muted)
        val targetList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        var locations = emptyList<StockLocationBox>()
        var targetLocationsLoaded = false
        var target: StockLocationBox? = null
        val selectTarget: (StockLocationBox) -> Unit = { location ->
            val fromHere = lines.count { it.item.locationId == location.id }
            if (fromHere == lines.size) {
                say("Todos os itens já estão em ${location.displayName}. Escolha outra caixa.", MdvPalette.Tone.DANGER)
            } else {
                target = location
                currentTransferTargetId = location.id
                selectedTarget.text = "Destino: ${location.displayName}"
                selectedTarget.setTextColor(green)
                say(
                    if (fromHere > 0) "Destino selecionado. $fromHere item(ns) já estão nela e ficam; os outros vão para ela."
                    else "Destino selecionado. Confira a quantidade e confirme.",
                    MdvPalette.Tone.SUCCESS,
                )
            }
        }
        val targetQuery = field("Pesquisar caixa de destino")
        val targetFilter = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                STOCK_LOCATION_FILTER_LABELS,
            )
        }
        val targetListStatus = text("", 13, pal.subtle)
        val allTargetsContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        var allTargetsExpanded = false
        lateinit var allTargetsToggle: Button
        allTargetsToggle = button("▸ Todas as caixas de destino") {
            allTargetsExpanded = !allTargetsExpanded
            allTargetsContent.visibility =
                if (allTargetsExpanded) View.VISIBLE else View.GONE
            val count = if (targetLocationsLoaded) " (${locations.size})" else ""
            allTargetsToggle.text =
                "${if (allTargetsExpanded) "▾" else "▸"} Todas as caixas de destino$count"
        }
        lateinit var renderTargetLocations: () -> Unit
        renderTargetLocations = {
            if (targetLocationsLoaded) {
                val visibleLocations = filterStockLocations(
                    locations,
                    targetQuery.text.toString(),
                    targetFilter.selectedItemPosition,
                )
                targetList.removeAllViews()
                visibleLocations.forEach { location ->
                    targetList.addView(
                        card(
                            location.displayName,
                            if (location.id in sourceLocationIds) "Origem de item(ns) deste lote" else (location.description ?: "Usar como destino"),
                            R.drawable.ic_map_marker_outline,
                        ) { selectTarget.invoke(location) },
                    )
                }
                targetListStatus.text = when {
                    locations.isEmpty() -> "Não existe outra caixa disponível."
                    visibleLocations.isEmpty() -> "Nenhuma caixa de destino encontrada."
                    visibleLocations.size == locations.size -> "${locations.size} caixa(s) disponível(is)."
                    else -> "${visibleLocations.size} de ${locations.size} caixa(s)."
                }
                allTargetsToggle.text =
                    "${if (allTargetsExpanded) "▾" else "▸"} Todas as caixas de destino (${locations.size})"
            }
        }
        targetQuery.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = renderTargetLocations()
            override fun afterTextChanged(s: Editable?) = Unit
        })
        targetFilter.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = renderTargetLocations()
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }

        val targetCard = sectionCard("Destino")
        root.addView(targetCard)
        targetCard.addView(selectedTarget)
        targetCard.addView(button("Ler QR da caixa de destino") {
            ensureCameraPermission(status) {
                launchScanner { value ->
                    val targetId = StockLocationBox.idFromQr(value)
                    val scanned = locations.firstOrNull { it.id == targetId }
                    if (scanned == null) {
                        status.text = "Este QR não pertence a uma caixa cadastrada."
                    } else {
                        selectTarget.invoke(scanned)
                    }
                }
            }
        })
        targetCard.addView(button("+ Criar novo local de estoque") {
            showCreateStockLocationDialog(firstItem.depositId) { created ->
                if (currentScreen != SCREEN_STOCK_TRANSFER) return@showCreateStockLocationDialog
                locations = locations.filter { it.id != created.id } + created
                targetLocationsLoaded = true
                renderTargetLocations()
                selectTarget.invoke(created)
            }
        })
        targetCard.addView(allTargetsToggle)
        allTargetsContent.addView(
            text("Pesquise ou filtre a caixa de destino:", 15, pal.muted),
        )
        allTargetsContent.addView(targetQuery)
        allTargetsContent.addView(targetFilter)
        allTargetsContent.addView(targetListStatus)
        allTargetsContent.addView(targetList)
        targetCard.addView(allTargetsContent)
        root.addView(reason)
        root.addView(status)

        lateinit var confirm: Button
        confirm = primaryButton("Confirmar movimentação de ${lines.size} produto(s)") {
            val selected = target
            val prepared = mutableListOf<StockTransferLine>()
            var validationError: String? = null
            lines.forEach { line ->
                val amount = quantityInputs[transferLineKey(line.item)]
                    ?.text
                    .toString()
                    .toIntOrNull()
                when {
                    amount == null || amount <= 0 ->
                        validationError = "Informe uma quantidade válida para ${line.item.productName}."
                    amount > line.item.available ->
                        validationError = "${line.item.productName}: máximo disponível ${line.item.available}."
                    line.item.depositId.isBlank() ->
                        validationError = "${line.item.productName} não possui depósito de origem válido."
                    line.item.locationId.isBlank() ->
                        validationError = "${line.item.productName} não possui caixa de origem válida."
                    line.item.locationId == selected?.id -> Unit // lote-destino-v1: já está no destino, fica onde está
                    else -> prepared += StockTransferLine(line.item, amount)
                }
            }
            val fail: (String) -> Unit = { message ->
                say(message, MdvPalette.Tone.DANGER)
                Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            }
            when {
                selected == null -> {
                    fail("Falta escolher o destino: leia o QR da caixa ou toque em Todas as caixas de destino.")
                    selectedTarget.text = "Destino: escolha a caixa aqui ⬇"
                    selectedTarget.setTextColor(pal.accent(MdvPalette.Tone.DANGER))
                    (root.parent as? ScrollView)?.smoothScrollTo(0, (targetCard.top - dp(12)).coerceAtLeast(0))
                }
                selected.depositId.isBlank() ->
                    fail("A caixa de destino não possui depósito válido.")
                validationError != null ->
                    fail(validationError!!)
                prepared.isEmpty() ->
                    fail("Nada para movimentar: os itens já estão em ${selected.displayName}.")
                else -> {
                    currentTransferLines = prepared
                    confirm.isEnabled = false
                    status.text = "Movimentando 0 de ${prepared.size} produto(s)…"
                    runAsync {
                        var succeeded = 0
                        val failures = mutableListOf<String>()
                        val failedLines = mutableListOf<StockTransferLine>()
                        prepared.forEachIndexed { index, line ->
                            runOnUiThread {
                                status.text = "Movimentando ${index + 1} de ${prepared.size}: ${line.item.productName}"
                            }
                            val payload = JSONObject()
                                .put("product_id", line.item.productId)
                                .put("from_deposit_id", line.item.depositId)
                                .put("from_location_id", line.item.locationId)
                                .put("to_deposit_id", selected.depositId)
                                .put("to_location_id", selected.id)
                                .put("quantity", line.quantity)
                                .put("reason", reason.text.toString().trim().ifBlank {
                                    "Movimentação pelo aplicativo Android"
                                })
                                .put(
                                    "notes",
                                    "Origem: ${line.item.locationName}; destino: ${selected.displayName}",
                                )
                            VpsApiClient(token.orEmpty())
                                .post("/stock-locations/transfers", payload)
                                .fold(
                                    onSuccess = { succeeded += 1 },
                                    onFailure = {
                                        failedLines += line
                                        failures += "${line.item.sku.ifBlank { line.item.productName }}: ${it.message ?: "falha"}"
                                    },
                                )
                        }
                        runOnUiThread {
                            val message = if (failures.isEmpty()) {
                                "$succeeded produto(s) movimentado(s) para ${selected.displayName}."
                            } else {
                                "$succeeded concluído(s); ${failures.size} falharam: ${failures.take(2).joinToString()}"
                            }
                            Toast.makeText(this, message, Toast.LENGTH_LONG).show()
                            if (failedLines.isEmpty()) {
                                currentTransferLines = emptyList()
                                currentTransferTargetId = null
                                if (returnsToSearch) {
                                    showStockLocations()
                                } else if (returnsToSingleSource) {
                                    showStockLocationContents(
                                        commonSourceLocationId.orEmpty(),
                                        currentStockLocationName ?: sourceLocationName,
                                    )
                                } else {
                                    showStockLocations()
                                }
                            } else {
                                currentTransferLines = failedLines
                                showStockBatchTransfer(failedLines)
                            }
                        }
                    }
                }
            }
        }
        root.addView(confirm)
        showContent(root)

        runAsync {
            VpsApiClient(token.orEmpty()).get("/stock-locations/locations").fold(
                onSuccess = { body ->
                    runCatching { StockLocationBox.parseList(body) }.fold(
                        onSuccess = { loaded ->
                            runOnUiThread {
                                if (currentScreen != SCREEN_STOCK_TRANSFER) return@runOnUiThread
                                locations = loaded // lote-destino-v1: caixa de origem também pode receber os outros itens
                                targetLocationsLoaded = true
                                renderTargetLocations()
                                currentTransferTargetId
                                    ?.let { id -> locations.firstOrNull { it.id == id } }
                                    ?.let(selectTarget)
                                if (locations.isEmpty()) {
                                    status.text = "Não existe outra caixa disponível para receber o produto."
                                } else if (target == null) {
                                    status.text = "Selecione uma caixa de destino."
                                }
                            }
                        },
                        onFailure = { error ->
                            runOnUiThread {
                                status.text = error.message ?: "Não foi possível ler as caixas."
                            }
                        },
                    )
                },
                onFailure = { error ->
                    runOnUiThread {
                        handleProtectedApiFailure(
                            error,
                            status,
                            "Não foi possível carregar as caixas de destino.",
                        )
                    }
                },
            )
        }
    }

    // ─── Repartir nos locais (repartir-locais-v1, 0.18.0) ─────────────────────────────
    // Dono (16/12/2026): "ler o código de barras, depois mostra os locais que já tem, dá como sugestão os locais que já tem para
    // movimentar e escolher a quantidade de cada uma que vai, e sempre dar como sugestão a loja" + "cards pequenos e sempre com o
    // campo para pesquisar e o de ler o QR do local". Origem = Entrada / Conferência; cada destino com quantidade = uma
    // transferência pela mesma rota do web (POST /stock-locations/transfers).
    private fun showStockDistribute(
        product: ProductLabelProduct,
        sources: List<StockLocationContent>,
        origin: StockLocationContent,
    ) {
        currentScreen = SCREEN_STOCK_DISTRIBUTE
        val root = screen()
        root.addView(back("Movimentar estoque") { showStockLocations() })
        root.addView(header("Repartir nos locais", "${product.name}\nSKU: ${product.sku.ifBlank { "-" }}"))

        val compact: (LinearLayout.() -> Unit) -> LinearLayout = { build ->
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(12), dp(6), dp(8), dp(6))
                surface(pal.surface, 12)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(6) }
                build()
            }
        }
        val label: (String, String) -> LinearLayout = { title, sub ->
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                addView(text(title, 15, pal.text).apply { setPadding(0, 0, 0, 0) })
                if (sub.isNotBlank()) addView(text(sub, 12, pal.muted).apply { setPadding(0, 0, 0, 0) })
            }
        }
        val small: (String, () -> Unit) -> Button = { txt, action ->
            Button(this).apply {
                text = txt
                minWidth = 0; minimumWidth = 0; minHeight = 0; minimumHeight = 0
                setPadding(dp(10), dp(4), dp(10), dp(4))
                setOnClickListener { action() }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { marginStart = dp(4) }
            }
        }

        // Origem (marcada). Outro local do produto: toque para trocar a origem.
        root.addView(sectionTitle("Origem"))
        sources.forEach { source ->
            val marcada = source.locationId == origin.locationId
            root.addView(
                compact {
                    addView(label((if (marcada) "✓ " else "") + source.locationName, "disponível: ${source.available}"))
                    if (!marcada) setOnClickListener { showStockDistribute(product, sources, source) }
                },
            )
        }

        val available = origin.available
        val quantities = linkedMapOf<String, Int>()
        val targets = linkedMapOf<String, StockLocationBox>()
        val here = sources.associate { it.locationId to it.quantity }
        val totalText = text("", 15, pal.text)
        val status = text("Carregando os locais…", 14, pal.muted)
        val targetsBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val say: (String, MdvPalette.Tone) -> Unit = { message, tone ->
            status.text = message
            status.setTextColor(pal.accent(tone))
        }

        lateinit var render: () -> Unit
        var confirmRef: Button? = null
        val updateTotal = {
            val total = quantities.values.sum()
            totalText.text = "Vai para os locais: $total de $available · fica em ${origin.locationName}: ${available - total}"
            totalText.setTextColor(if (total > available) pal.accent(MdvPalette.Tone.DANGER) else pal.text)
            val locais = quantities.values.count { it > 0 }
            confirmRef?.text = if (total > 0) "Confirmar: $total em $locais local(is)" else "Confirmar"
        }
        render = {
            targetsBox.removeAllViews()
            if (targets.isEmpty()) targetsBox.addView(text("Nenhum local ainda: pesquise ou leia o QR.", 13, pal.muted))
            targets.values.forEach { box ->
                val qty = quantities[box.id] ?: 0
                val qtyView = text(qty.toString(), 17, pal.text).apply {
                    setPadding(dp(8), 0, dp(8), 0)
                    gravity = Gravity.CENTER
                    minWidth = dp(32)
                }
                val set: (Int) -> Unit = { v ->
                    quantities[box.id] = v.coerceIn(0, available)
                    qtyView.text = (quantities[box.id] ?: 0).toString()
                    updateTotal()
                }
                val tag = if (box.isDefault) "Loja · " else ""
                val ja = here[box.id]?.let { "já tem $it" } ?: "novo local"
                targetsBox.addView(
                    compact {
                        addView(label(box.displayName, "$tag$ja"))
                        addView(small("−") { set((quantities[box.id] ?: 0) - 1) })
                        addView(qtyView)
                        addView(small("+") { set((quantities[box.id] ?: 0) + 1) })
                        addView(small("Resto") {
                            val outros = quantities.filterKeys { it != box.id }.values.sum()
                            set(available - outros)
                        })
                    },
                )
            }
            updateTotal()
        }
        var locations = emptyList<StockLocationBox>()
        var refreshTiles: () -> Unit = {}
        val addTarget: (StockLocationBox) -> Unit = { box ->
            when (box.id) {
                origin.locationId -> say("${box.displayName} é a origem. Escolha outro local.", MdvPalette.Tone.DANGER)
                in targets -> say("${box.displayName} já está na lista.", MdvPalette.Tone.INFO)
                else -> {
                    // repartir-locais-v3 (dono: "como faz para movimentar 2 para uma caixa e 3 para outra, não achei"): o local tocado
                    // entra na lista já com o que falta repartir, e a tela sobe até a lista
                    val falta = (available - quantities.values.sum()).coerceAtLeast(0)
                    targets[box.id] = box
                    quantities[box.id] = falta
                    render()
                    refreshTiles()
                    say("${box.displayName} entrou na lista com $falta. Ajuste no − / + se precisar.", MdvPalette.Tone.SUCCESS)
                    Toast.makeText(this, "${box.displayName}: $falta", Toast.LENGTH_SHORT).show()
                    targetsBox.post { (root.parent as? ScrollView)?.smoothScrollTo(0, (targetsBox.top - dp(80)).coerceAtLeast(0)) }
                }
            }
        }

        root.addView(sectionTitle("Para onde vai"))
        root.addView(totalText)
        root.addView(targetsBox)

        // Sempre visíveis: pesquisar local e ler o QR do local.
        val searchCard = sectionCard("Outro local", "Toque no local para ele entrar na lista lá em cima.")
        val query = field("Pesquisar local (nome ou número)")
        val results = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        searchCard.addView(button("Ler QR do local") {
            ensureCameraPermission(status) {
                launchScanner { value ->
                    val id = StockLocationBox.idFromQr(value)
                    val box = locations.firstOrNull { it.id == id }
                    if (box == null) say("Este QR não é de um local cadastrado.", MdvPalette.Tone.DANGER) else addTarget(box)
                }
            }
        })
        searchCard.addView(query)
        // repartir-locais-v2 (dono 16/12: "faltou os cards dos depósitos para poder selecionar"): cards dos depósitos (filtro)
        // e, embaixo, cards pequenos de todos os locais do depósito escolhido; toque = entra na lista com quantidade.
        var deposits = emptyList<Pair<String, String>>()
        var depositChosen: String? = null
        val depositRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        searchCard.addView(HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            addView(depositRow)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(8) }
        })
        val grid = GridLayout(this).apply { columnCount = 3 }
        searchCard.addView(grid)
        searchCard.addView(results)
        lateinit var renderResults: () -> Unit
        val tile: (String, String, Boolean, () -> Unit) -> TextView = { title, sub, on, action ->
            TextView(this).apply {
                text = if (sub.isBlank()) title else "$title\n$sub"
                textSize = 13f
                gravity = Gravity.CENTER
                setTextColor(if (on) pal.onPrimary else pal.text)
                setPadding(dp(6), dp(8), dp(6), dp(8))
                surface(if (on) green else pal.surface, 10)
                setOnClickListener { action() }
            }
        }
        val renderDeposits = {
            depositRow.removeAllViews()
            (listOf<Pair<String?, String>>(null to "Todos") + deposits.map { it.first to it.second }).forEach { (id, name) ->
                depositRow.addView(
                    tile(name, "", depositChosen == id) { depositChosen = id; renderResults() }.apply {
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        ).apply { marginEnd = dp(6) }
                        setPadding(dp(14), dp(8), dp(14), dp(8))
                    },
                )
            }
        }
        renderResults = {
            renderDeposits()
            grid.removeAllViews()
            results.removeAllViews()
            val visiveis = filterStockLocations(locations, query.text.toString(), 0)
                .filter { it.id != origin.locationId && (depositChosen == null || it.depositId == depositChosen) }
            val cell = ((resources.displayMetrics.widthPixels - dp(96)) / 3).coerceAtLeast(dp(80))
            visiveis.take(150).forEach { box ->
                val ja = box.id in targets
                grid.addView(
                    tile(box.displayName, if (ja) "✓ na lista" else here[box.id]?.let { "tem $it" } ?: "", ja) {
                        if (!ja) addTarget(box)
                    }.apply {
                        layoutParams = GridLayout.LayoutParams().apply {
                            width = cell
                            setMargins(dp(3), dp(3), dp(3), dp(3))
                        }
                    },
                )
            }
            if (visiveis.isEmpty() && locations.isNotEmpty()) results.addView(text("Nenhum local encontrado.", 13, pal.muted))
        }
        query.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = renderResults()
            override fun afterTextChanged(s: Editable?) = Unit
        })

        val reason = field("Motivo (opcional)").apply { setText("Movimentação pelo aplicativo Android") }
        root.addView(reason)
        root.addView(status)

        lateinit var confirm: Button
        confirm = primaryButton("Confirmar") {
            val erro = StockDistribution.validate(available, quantities)
            if (erro != null) {
                say(erro, MdvPalette.Tone.DANGER)
                Toast.makeText(this, erro, Toast.LENGTH_LONG).show()
                return@primaryButton
            }
            val plano = StockDistribution.plan(quantities)
            confirm.isEnabled = false
            runAsync {
                val falhas = mutableListOf<String>()
                plano.forEachIndexed { index, (id, qty) ->
                    val box = targets.getValue(id)
                    runOnUiThread { status.text = "Movimentando ${index + 1} de ${plano.size}: $qty para ${box.displayName}…" }
                    val payload = JSONObject()
                        .put("product_id", origin.productId)
                        .put("from_deposit_id", origin.depositId)
                        .put("from_location_id", origin.locationId)
                        .put("to_deposit_id", box.depositId)
                        .put("to_location_id", box.id)
                        .put("quantity", qty)
                        .put("reason", reason.text.toString().trim().ifBlank { "Movimentação pelo aplicativo Android" })
                        .put("notes", "Origem: ${origin.locationName}; destino: ${box.displayName}")
                    VpsApiClient(token.orEmpty()).post("/stock-locations/transfers", payload).fold(
                        onSuccess = { quantities[id] = 0 },
                        onFailure = { falhas += "${box.displayName}: ${it.message ?: "falha"}" },
                    )
                }
                runOnUiThread {
                    if (currentScreen != SCREEN_STOCK_DISTRIBUTE) return@runOnUiThread
                    if (falhas.isEmpty()) {
                        // repartir-locais-v4 (dono: "colocar a confirmação do como ficou o produto com o botão para fechar")
                        mostrarComoFicou(product, plano.map { (id, qty) -> targets.getValue(id).displayName to qty }, origin.locationName)
                    } else {
                        // só o que falhou continua na tela para tentar de novo
                        render()
                        confirm.isEnabled = true
                        say("Não saiu: ${falhas.joinToString("; ")}. Toque em Confirmar para tentar de novo.", MdvPalette.Tone.DANGER)
                    }
                }
            }
        }
        root.addView(confirm)
        confirmRef = confirm
        root.addView(searchCard) // repartir-locais-v3: a lista de locais fica embaixo do Confirmar
        render()
        showContent(root)

        runAsync {
            // repartir-locais-v2: nomes dos depósitos para os cards
            VpsApiClient(token.orEmpty()).get("/stock-locations/deposits").fold(
                onSuccess = { body ->
                    val lista = runCatching {
                        val arr = org.json.JSONArray(body)
                        (0 until arr.length()).map { arr.getJSONObject(it) }
                            .map { it.optString("id") to it.optString("name", "Depósito") }
                            .filter { it.first.isNotBlank() }
                    }.getOrDefault(emptyList())
                    runOnUiThread {
                        if (currentScreen != SCREEN_STOCK_DISTRIBUTE) return@runOnUiThread
                        deposits = lista
                        renderResults()
                    }
                },
                onFailure = { },
            )
        }
        runAsync {
            VpsApiClient(token.orEmpty()).get("/stock-locations/locations").fold(
                onSuccess = { body ->
                    val loaded = runCatching { StockLocationBox.parseList(body) }.getOrDefault(emptyList())
                    runOnUiThread {
                        if (currentScreen != SCREEN_STOCK_DISTRIBUTE) return@runOnUiThread
                        locations = loaded
                        refreshTiles = renderResults
                        StockDistribution.suggestions(origin, sources, loaded).forEach { box ->
                            targets.putIfAbsent(box.id, box)
                            quantities.putIfAbsent(box.id, 0)
                        }
                        render()
                        renderResults()
                        say(
                            if (targets.isEmpty()) "Pesquise ou leia o QR do local de destino."
                            else "Sugestões: a Loja e os locais onde o produto já está. Coloque a quantidade de cada um.",
                            MdvPalette.Tone.INFO,
                        )
                    }
                },
                onFailure = { error ->
                    runOnUiThread { handleProtectedApiFailure(error, status, "Não foi possível carregar os locais.") }
                },
            )
        }
    }

    /** repartir-locais-v4: depois de movimentar, mostra o que foi e onde o produto está agora; "Fechar" volta para a leitura. */
    private fun mostrarComoFicou(product: ProductLabelProduct, movidos: List<Pair<String, Int>>, origem: String) {
        val total = movidos.sumOf { it.second }
        val abrir: (String) -> Unit = { ondeEsta ->
            if (currentScreen == SCREEN_STOCK_DISTRIBUTE) {
                val texto = buildString {
                    append(product.name).append("\nSKU: ").append(product.sku.ifBlank { "-" }).append("\n\n")
                    append("Movimentado de ").append(origem).append(":\n")
                    movidos.forEach { (nome, qty) -> append("- ").append(qty).append(" para ").append(nome).append("\n") }
                    append("\nComo ficou:\n").append(ondeEsta)
                }
                AlertDialog.Builder(this)
                    .setTitle("✅ Movimentação concluída ($total)")
                    .setMessage(texto)
                    .setCancelable(false)
                    .setPositiveButton("Fechar") { d, _ -> d.dismiss(); showStockLocations() }
                    .show()
            }
        }
        runAsync {
            val ondeEsta = VpsApiClient(token.orEmpty())
                .get("/stock-locations/products/${URLEncoder.encode(product.id, "UTF-8")}/distribution")
                .fold(
                    onSuccess = { body ->
                        runCatching {
                            val locais = StockLocationContent.parseDistribution(body, product)
                            if (locais.isEmpty()) "- sem saldo em nenhum local"
                            else locais.joinToString("\n") { "- ${it.locationName}: ${it.quantity}" }
                        }.getOrDefault("- não consegui ler agora")
                    },
                    onFailure = { "- não consegui ler agora" },
                )
            runOnUiThread { abrir(ondeEsta) }
        }
    }

    // ─── Transferir entre locais (0.15.0) ────────────────────────────────────────
    // Origem → destino → itens numa tela só. Acessório usa /stock-locations/transfers (mesma rota do web);
    // celular usa /admin/units/transfers pelo IMEI (mesma rota de Aparelhos → Transferir aparelhos).

    private fun showLocationTransfer() {
        currentScreen = SCREEN_LOCATION_TRANSFER
        val root = screen()
        root.addView(back("Transferir entre locais") { showDashboard() })
        root.addView(header("Transferir entre locais", "Origem → destino → itens."))

        val status = text("", 14, pal.muted)
        val originBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val destinationBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val searchResults = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val cartBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val summaryBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val resultBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val historyBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val reason = field("Motivo (opcional)")
        val codeInput = field("Bipe EAN, SKU ou IMEI — ou digite o nome").apply {
            isSingleLine = true
            imeOptions = EditorInfo.IME_ACTION_DONE
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        }
        lateinit var moveButton: Button
        lateinit var render: () -> Unit

        fun setStatus(message: String, tone: MdvPalette.Tone = MdvPalette.Tone.NEUTRAL) {
            status.text = message
            status.setTextColor(pal.accent(tone))
        }

        fun lineFor(item: LocationStockItem) = TransferCartLine(
            kind = TransferLineKind.PRODUCT,
            productId = item.productId,
            name = item.name,
            sku = item.sku,
            imageUrl = item.imageUrl,
            quantity = 1,
            originAvailable = item.available,
            destinationQuantity = moveDestinationQuantities[item.productId] ?: 0,
        )

        fun addProduct(item: LocationStockItem) {
            val add = {
                val before = moveLines.firstOrNull { it.key == "product|${item.productId}" }?.quantity ?: 0
                moveLines = LocationTransferRules.addOne(moveLines, lineFor(item))
                val now = moveLines.first { it.key == "product|${item.productId}" }
                if (now.overBalance) {
                    setStatus("${item.name}: ${now.quantity} passa do saldo da origem (${item.available}).", MdvPalette.Tone.DANGER)
                } else {
                    setStatus(if (before == 0) "✓ ${item.name} adicionado." else "✓ ${item.name}: ${now.quantity} un.", MdvPalette.Tone.SUCCESS)
                }
                searchResults.removeAllViews()
                render()
            }
            when (item.productId) {
                in moveSerializedProducts -> setStatus("${item.name} é celular: bipe o IMEI do aparelho.", MdvPalette.Tone.WARNING)
                in moveQuantityProducts -> add()
                else -> {
                    setStatus("Conferindo ${item.name}…")
                    runAsync {
                        val id = URLEncoder.encode(item.productId, "UTF-8")
                        val result = VpsApiClient(token.orEmpty()).get("/units?product_id=$id&status=available")
                        runOnUiThread {
                            if (currentScreen != SCREEN_LOCATION_TRANSFER) return@runOnUiThread
                            result.fold(
                                onSuccess = { body ->
                                    val serialized = runCatching { JSONArray(body).length() > 0 }.getOrDefault(false)
                                    if (serialized) {
                                        moveSerializedProducts += item.productId
                                        setStatus("${item.name} é celular: bipe o IMEI do aparelho.", MdvPalette.Tone.WARNING)
                                    } else {
                                        moveQuantityProducts += item.productId
                                        add()
                                    }
                                },
                                onFailure = { handleProtectedApiFailure(it, status, "Não foi possível conferir o produto.") },
                            )
                        }
                    }
                }
            }
        }

        fun addUnit(unit: SerializedUnit, identifier: String) {
            val origin = moveOrigin ?: return
            val destination = moveDestination
            when {
                !unit.movable -> {
                    setStatus("${unit.productName} (${identifier}) está ${unitStatusWord(unit.status)} e não pode ser transferido.", MdvPalette.Tone.DANGER)
                    return
                }
                destination != null && unit.locationId == destination.id -> {
                    setStatus("${unit.productName} já está no destino.", MdvPalette.Tone.WARNING)
                    return
                }
            }
            val line = TransferCartLine(
                kind = TransferLineKind.UNIT,
                productId = unit.productId,
                name = unit.productName,
                sku = unit.productSku,
                imageUrl = moveOriginItems.firstOrNull { it.productId == unit.productId }?.imageUrl,
                quantity = 1,
                originAvailable = moveOriginItems.firstOrNull { it.productId == unit.productId }?.available ?: 0,
                destinationQuantity = moveDestinationQuantities[unit.productId] ?: 0,
                identifier = identifier,
                unitId = unit.id,
                unitLocationId = unit.locationId,
            )
            if (moveLines.any { it.key == line.key }) {
                setStatus("Esse aparelho já está na lista.", MdvPalette.Tone.WARNING)
                return
            }
            moveLines = moveLines + line
            if (line.outsideOrigin(origin.id)) {
                val where = moveLocations.firstOrNull { it.id == unit.locationId }?.displayName ?: "outro local"
                setStatus("✓ ${unit.productName} adicionado. Atenção: está em $where, não na origem.", MdvPalette.Tone.WARNING)
            } else {
                setStatus("✓ ${unit.productName} (IMEI ${identifier}) adicionado.", MdvPalette.Tone.SUCCESS)
            }
            searchResults.removeAllViews()
            render()
        }

        fun lookupUnit(code: String, notFound: () -> Unit) {
            setStatus("Procurando aparelho ${code}…")
            runAsync {
                val result = VpsApiClient(token.orEmpty()).get("/units/by-identifier/${URLEncoder.encode(code, "UTF-8")}")
                runOnUiThread {
                    if (currentScreen != SCREEN_LOCATION_TRANSFER) return@runOnUiThread
                    result.fold(
                        onSuccess = { body ->
                            val units = runCatching { SerializedUnit.parseList(body) }.getOrDefault(emptyList())
                            when {
                                units.isEmpty() -> notFound()
                                units.size > 1 -> setStatus("Mais de um aparelho com $code. Use o outro IMEI ou o serial.", MdvPalette.Tone.DANGER)
                                else -> addUnit(units.first(), code)
                            }
                        },
                        onFailure = { handleProtectedApiFailure(it, status, "Não foi possível consultar o IMEI.") },
                    )
                }
            }
        }

        fun handleCode(raw: String) {
            val code = raw.trim()
            if (code.isBlank()) return
            if (moveOrigin == null) {
                setStatus("Escolha a origem primeiro.", MdvPalette.Tone.WARNING)
                return
            }
            if (!moveOriginLoaded) {
                setStatus("Aguarde: carregando os produtos da origem…", MdvPalette.Tone.WARNING)
                return
            }
            searchResults.removeAllViews()
            LocationTransferRules.matchByCode(moveOriginItems, code)?.let {
                addProduct(it)
                return
            }
            val notInOrigin = { setStatus("Não achei “$code” na origem.", MdvPalette.Tone.DANGER) }
            if (LocationTransferRules.looksLikeImei(code)) {
                lookupUnit(code, notInOrigin)
                return
            }
            val found = LocationTransferRules.searchByName(moveOriginItems, code)
            when {
                found.size == 1 -> addProduct(found.first())
                found.size > 1 -> {
                    setStatus("${found.size} produtos na origem. Toque no certo.")
                    found.take(12).forEach { item ->
                        searchResults.addView(
                            card(
                                item.name,
                                "SKU ${item.sku.ifBlank { "-" }} · disponível ${item.available}",
                                R.drawable.ic_plus,
                            ) { addProduct(item) },
                        )
                    }
                }
                else -> lookupUnit(code, notInOrigin)
            }
        }

        fun loadDestination(location: StockLocationBox) {
            runAsync {
                val path = "/stock-locations/locations/${URLEncoder.encode(location.id, "UTF-8")}/contents"
                val result = VpsApiClient(token.orEmpty()).get(path)
                runOnUiThread {
                    if (currentScreen != SCREEN_LOCATION_TRANSFER || moveDestination?.id != location.id) return@runOnUiThread
                    result.onSuccess { body ->
                        val items = runCatching { LocationStockItem.parseContents(body) }.getOrDefault(emptyList())
                        moveDestinationQuantities = items.associate { it.productId to it.quantity }
                        moveLines = moveLines.map { it.copy(destinationQuantity = moveDestinationQuantities[it.productId] ?: 0) }
                        render()
                    }.onFailure { handleProtectedApiFailure(it, status, "Não foi possível ler o destino.") }
                }
            }
        }

        fun loadOrigin(location: StockLocationBox) {
            moveOriginLoaded = false
            setStatus("Carregando produtos de ${location.displayName}…")
            runAsync {
                val path = "/stock-locations/locations/${URLEncoder.encode(location.id, "UTF-8")}/contents"
                val result = VpsApiClient(token.orEmpty()).get(path)
                runOnUiThread {
                    if (currentScreen != SCREEN_LOCATION_TRANSFER || moveOrigin?.id != location.id) return@runOnUiThread
                    result.fold(
                        onSuccess = { body ->
                            moveOriginItems = runCatching { LocationStockItem.parseContents(body) }.getOrDefault(emptyList())
                            moveOriginLoaded = true
                            val byId = moveOriginItems.associateBy { it.productId }
                            moveLines = moveLines.map { line ->
                                if (line.kind == TransferLineKind.PRODUCT) line.copy(originAvailable = byId[line.productId]?.available ?: 0) else line
                            }
                            setStatus(
                                if (moveOriginItems.isEmpty()) "${location.displayName} está vazio. Celular pode ser bipado pelo IMEI."
                                else "${moveOriginItems.size} produto(s) na origem. Bipe ou digite.",
                            )
                            render()
                        },
                        onFailure = { handleProtectedApiFailure(it, status, "Não foi possível abrir a origem.") },
                    )
                }
            }
        }

        val chooseOrigin: (StockLocationBox) -> Unit = { location ->
            if (location.id == moveDestination?.id) {
                setStatus("Origem e destino precisam ser diferentes.", MdvPalette.Tone.DANGER)
            } else {
                if (moveOrigin?.id != location.id) {
                    moveLines = moveLines.filter { it.kind == TransferLineKind.UNIT }
                    moveLastResult = emptyList()
                }
                moveOrigin = location
                moveOriginItems = emptyList()
                render()
                loadOrigin(location)
            }
        }
        val chooseDestination: (StockLocationBox) -> Unit = { location ->
            if (location.id == moveOrigin?.id) {
                setStatus("Origem e destino precisam ser diferentes.", MdvPalette.Tone.DANGER)
            } else {
                moveDestination = location
                moveDestinationQuantities = emptyMap()
                setStatus("Destino: ${location.displayName}.", MdvPalette.Tone.SUCCESS)
                render()
                loadDestination(location)
            }
        }

        fun stepCard(
            box: LinearLayout,
            step: String,
            title: String,
            selected: StockLocationBox?,
            detail: String?,
            tone: MdvPalette.Tone,
            onPick: (StockLocationBox) -> Unit,
            allowCreate: Boolean,
        ) {
            box.removeAllViews()
            val cardView = sectionCard()
            cardView.addView(
                LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    addView(
                        TextView(this@MainActivity).apply {
                            text = step
                            gravity = Gravity.CENTER
                            textSize = 15f
                            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                            setTextColor(if (selected != null) pal.onPrimary else pal.accent(tone))
                            background = MdvShapes.pill(if (selected != null) pal.primary else pal.container(tone), dp(32).toFloat())
                        },
                        LinearLayout.LayoutParams(dp(32), dp(32)).apply { marginEnd = dp(12) },
                    )
                    addView(
                        LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.VERTICAL
                            addView(text(title, 13, pal.subtle).apply { setPadding(0, 0, 0, 0) })
                            addView(text(selected?.displayName ?: "Não escolhido", 19, if (selected != null) pal.text else pal.subtle).apply {
                                setPadding(0, 0, 0, 0)
                            })
                        },
                        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                    )
                },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(10)
                },
            )
            if (detail != null) cardView.addView(chipRow(chip(detail, tone)))
            cardView.addView(
                LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    addView(button("Ler QR") {
                        ensureCameraPermission(status) {
                            launchScanner { value ->
                                val id = StockLocationBox.idFromQr(value)
                                val found = moveLocations.firstOrNull { it.id == id }
                                if (found == null) setStatus("Este QR não pertence a um local cadastrado.", MdvPalette.Tone.DANGER)
                                else onPick(found)
                            }
                        }
                    }.apply {
                        setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_qrcode_scan, 0, 0, 0)
                        compoundDrawablePadding = dp(6)
                        compoundDrawableTintList = ColorStateList.valueOf(pal.onPrimaryContainer)
                    }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
                    addView(button(if (selected == null) "Escolher" else "Trocar") {
                        showLocationPicker(title, moveLocations, onPick)
                    }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                },
            )
            if (allowCreate) {
                cardView.addView(outlinedButton("+ Criar novo local de estoque") {
                    showCreateStockLocationDialog(moveOrigin?.depositId) { created ->
                        if (currentScreen != SCREEN_LOCATION_TRANSFER) return@showCreateStockLocationDialog
                        moveLocations = moveLocations.filter { it.id != created.id } + created
                        onPick(created)
                    }
                })
            }
            box.addView(cardView)
        }

        fun cartLineCard(line: TransferCartLine): View = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(14), dp(14), dp(10))
            surface(if (line.result == TransferLineResult.ERROR) pal.dangerContainer else pal.surface)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10)
            }
            val isUnit = line.kind == TransferLineKind.UNIT
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    if (!isUnit && !line.imageUrl.isNullOrBlank()) {
                        val photo = ImageView(this@MainActivity).apply {
                            scaleType = ImageView.ScaleType.FIT_CENTER
                            surface(pal.surfaceVariant, 12)
                            setPadding(dp(3), dp(3), dp(3), dp(3))
                            contentDescription = "Foto de ${line.name}"
                        }
                        addView(photo, LinearLayout.LayoutParams(dp(52), dp(52)).apply { marginEnd = dp(12) })
                        loadProductImage(line.imageUrl, photo)
                    } else {
                        addView(iconBadge(
                            if (isUnit) R.drawable.ic_cellphone else R.drawable.ic_package_variant_closed,
                            if (isUnit) MdvPalette.Tone.VIOLET else MdvPalette.Tone.PRIMARY,
                            52,
                        ).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = dp(12) })
                    }
                    addView(
                        LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.VERTICAL
                            addView(text(line.name, 16, pal.text).apply { setPadding(0, 0, 0, dp(2)); maxLines = 2 })
                            addView(text(
                                if (isUnit) "IMEI ${line.identifier}" else "SKU ${line.sku.ifBlank { "-" }}",
                                13,
                                pal.muted,
                            ).apply { setPadding(0, 0, 0, 0) })
                        },
                        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                    )
                    addView(ImageView(this@MainActivity).apply {
                        setImageResource(R.drawable.ic_close)
                        imageTintList = ColorStateList.valueOf(pal.subtle)
                        contentDescription = "Remover ${line.name} da lista"
                        setPadding(dp(8), dp(8), dp(8), dp(8))
                        background = MdvShapes.clickable(MdvShapes.pill(0, dp(40).toFloat()), pal.ripple, dp(20).toFloat())
                        isClickable = true
                        setOnClickListener {
                            moveLines = moveLines.filter { it.key != line.key }
                            render()
                        }
                    }, LinearLayout.LayoutParams(dp(40), dp(40)))
                },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(10)
                },
            )
            val chips = mutableListOf<View>()
            if (isUnit) chips += chip("Celular", MdvPalette.Tone.VIOLET)
            if (!isUnit) chips += chip("Origem: ${line.originAvailable}", if (line.overBalance) MdvPalette.Tone.DANGER else MdvPalette.Tone.NEUTRAL)
            chips += chip("Destino: ${line.destinationQuantity}", MdvPalette.Tone.INFO)
            moveOrigin?.let { origin ->
                if (line.outsideOrigin(origin.id)) chips += chip("Fora da origem", MdvPalette.Tone.WARNING)
            }
            addView(chipRow(*chips.toTypedArray()))
            if (line.overBalance) {
                addView(text("Passa do saldo da origem (${line.originAvailable}).", 13, pal.danger).apply { setPadding(0, 0, 0, dp(6)) })
            }
            if (line.result == TransferLineResult.ERROR && line.message.isNotBlank()) {
                addView(text("Falhou: ${line.message}", 13, pal.danger).apply { setPadding(0, 0, 0, dp(6)) })
            }
            if (!isUnit) {
                val qty = EditText(this@MainActivity).apply {
                    inputType = InputType.TYPE_CLASS_NUMBER
                    setText(line.quantity.toString())
                    gravity = Gravity.CENTER
                    textSize = 17f
                    setSelectAllOnFocus(true)
                    setPadding(dp(4), 0, dp(4), 0)
                    contentDescription = "Quantidade de ${line.name}"
                }
                fun setQty(value: Int) {
                    moveLines = moveLines.map { if (it.key == line.key) it.copy(quantity = value.coerceAtLeast(1)) else it }
                    render()
                }
                addView(
                    LinearLayout(this@MainActivity).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        addView(text("Mover", 14, pal.muted).apply { setPadding(0, 0, 0, 0) },
                            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                        addView(Button(this@MainActivity).apply {
                            setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_minus, 0, 0, 0)
                            compoundDrawableTintList = ColorStateList.valueOf(pal.onPrimaryContainer)
                            setPadding(dp(12), 0, dp(12), 0)
                            contentDescription = "Diminuir quantidade de ${line.name}"
                            setOnClickListener { setQty(line.quantity - 1) }
                        }, LinearLayout.LayoutParams(dp(48), dp(44)))
                        addView(qty, LinearLayout.LayoutParams(dp(64), dp(44)).apply {
                            marginStart = dp(6)
                            marginEnd = dp(6)
                        })
                        addView(Button(this@MainActivity).apply {
                            setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_plus, 0, 0, 0)
                            compoundDrawableTintList = ColorStateList.valueOf(pal.onPrimaryContainer)
                            setPadding(dp(12), 0, dp(12), 0)
                            contentDescription = "Aumentar quantidade de ${line.name}"
                            setOnClickListener { setQty(line.quantity + 1) }
                        }, LinearLayout.LayoutParams(dp(48), dp(44)))
                    },
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = dp(4)
                    },
                )
                qty.addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
                    override fun afterTextChanged(s: Editable?) {
                        val value = s?.toString()?.toIntOrNull() ?: return
                        if (value == moveLines.firstOrNull { it.key == line.key }?.quantity) return
                        moveLines = moveLines.map { if (it.key == line.key) it.copy(quantity = value) else it }
                        renderMoveSummary(summaryBox, moveButton)
                    }
                })
            }
        }

        fun renderResults() {
            resultBox.removeAllViews()
            if (moveLastResult.isEmpty()) return
            val ok = moveLastResult.count { it.result == TransferLineResult.OK }
            val failed = moveLastResult.count { it.result == TransferLineResult.ERROR }
            val cardView = sectionCard(
                "Resultado",
                if (failed == 0) "Tudo movido." else "$ok ok · $failed com erro.",
                if (failed == 0) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.WARNING,
            )
            moveLastResult.forEach { line ->
                val okLine = line.result == TransferLineResult.OK
                cardView.addView(
                    LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        addView(chip(if (okLine) "✓ ok" else "✕ erro", if (okLine) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.DANGER))
                        addView(text(
                            buildString {
                                append(if (line.kind == TransferLineKind.UNIT) "${line.name} · IMEI ${line.identifier}" else "${line.quantity}× ${line.name}")
                                if (line.message.isNotBlank()) append("\n").append(line.message)
                            },
                            14,
                            pal.text,
                        ).apply { setPadding(0, 0, 0, 0) }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                    },
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = dp(8)
                    },
                )
            }
            if (failed > 0) {
                cardView.addView(button("Repetir os que falharam ($failed)") {
                    moveLines = moveLastResult.filter { it.result == TransferLineResult.ERROR }
                        .map { it.copy(result = TransferLineResult.PENDING, message = "") }
                    moveLastResult = emptyList()
                    render()
                    executeLocationTransfer(reason.text.toString(), status) { render() }
                })
            }
            cardView.addView(outlinedButton("Fechar resultado") {
                moveLastResult = emptyList()
                render()
            })
            resultBox.addView(cardView)
        }

        fun renderHistory() {
            historyBox.removeAllViews()
            val entries = TransferHistoryEntry.parseList(sessionPreferences.getString(LOCATION_TRANSFER_HISTORY_KEY, null))
            if (entries.isEmpty()) return
            historyBox.addView(sectionTitle("Últimas transferências"))
            entries.take(10).forEach { entry ->
                historyBox.addView(
                    LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.TOP
                        setPadding(dp(14), dp(14), dp(14), dp(12))
                        surface(pal.surface)
                        addView(iconBadge(R.drawable.ic_history, if (entry.failCount == 0) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.WARNING, 40).apply {
                            (layoutParams as LinearLayout.LayoutParams).marginEnd = dp(12)
                        })
                        addView(
                            LinearLayout(this@MainActivity).apply {
                                orientation = LinearLayout.VERTICAL
                                addView(text("${entry.origin} → ${entry.destination}", 15, pal.text).apply { setPadding(0, 0, 0, dp(2)) })
                                addView(text(
                                    DateTimeFormatter.ofPattern("dd/MM 'às' HH:mm")
                                        .withZone(ZoneId.of("America/Sao_Paulo"))
                                        .format(Instant.ofEpochMilli(entry.atMillis)),
                                    12,
                                    pal.subtle,
                                ).apply { setPadding(0, 0, 0, dp(6)) })
                                val chips = mutableListOf<View>(chip("${entry.okCount} ok", MdvPalette.Tone.SUCCESS))
                                if (entry.failCount > 0) chips += chip("${entry.failCount} erro", MdvPalette.Tone.DANGER)
                                addView(chipRow(*chips.toTypedArray()))
                                if (entry.items.isNotEmpty()) {
                                    addView(text(entry.items.take(4).joinToString("\n") +
                                        if (entry.items.size > 4) "\n+${entry.items.size - 4} item(ns)" else "", 13, pal.muted).apply {
                                        setPadding(0, 0, 0, 0)
                                    })
                                }
                            },
                            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                        )
                        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                            bottomMargin = dp(10)
                        }
                    },
                )
            }
        }

        render = {
            stepCard(
                originBox, "1", "Origem", moveOrigin,
                when {
                    moveOrigin == null -> null
                    !moveOriginLoaded -> "Carregando…"
                    else -> "${moveOriginItems.size} produto(s)"
                },
                MdvPalette.Tone.PRIMARY, chooseOrigin, allowCreate = false,
            )
            stepCard(
                destinationBox, "2", "Destino", moveDestination,
                if (moveDestination != null) "Recebe os itens" else null,
                MdvPalette.Tone.INFO, chooseDestination, allowCreate = true,
            )
            cartBox.removeAllViews()
            if (moveLines.isEmpty()) {
                cartBox.addView(text("Nenhum item ainda.\nCada leitura soma 1.", 14, pal.subtle))
            } else {
                moveLines.forEach { cartBox.addView(cartLineCard(it)) }
            }
            renderMoveSummary(summaryBox, moveButton)
            renderResults()
            renderHistory()
        }

        root.addView(originBox)
        root.addView(destinationBox)

        val itemsCard = sectionCard()
        itemsCard.addView(
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(
                    TextView(this@MainActivity).apply {
                        text = "3"
                        gravity = Gravity.CENTER
                        textSize = 15f
                        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                        setTextColor(pal.violet)
                        background = MdvShapes.pill(pal.violetContainer, dp(32).toFloat())
                    },
                    LinearLayout.LayoutParams(dp(32), dp(32)).apply { marginEnd = dp(12) },
                )
                addView(
                    LinearLayout(this@MainActivity).apply {
                        orientation = LinearLayout.VERTICAL
                        addView(text("Itens", 13, pal.subtle).apply { setPadding(0, 0, 0, 0) })
                        addView(text("Bipe ou pesquise", 19, pal.text).apply { setPadding(0, 0, 0, 0) })
                    },
                )
            },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(12)
            },
        )
        itemsCard.addView(codeInput)
        itemsCard.addView(
            LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                addView(button("Câmera") {
                    ensureCameraPermission(status) {
                        launchScanner { value -> handleCode(value) }
                    }
                }.apply {
                    setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_barcode_scan, 0, 0, 0)
                    compoundDrawablePadding = dp(6)
                    compoundDrawableTintList = ColorStateList.valueOf(pal.onPrimaryContainer)
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
                addView(button("Adicionar") {
                    val value = codeInput.text.toString()
                    codeInput.setText("")
                    handleCode(value)
                }.apply {
                    setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_magnify, 0, 0, 0)
                    compoundDrawablePadding = dp(6)
                    compoundDrawableTintList = ColorStateList.valueOf(pal.onPrimaryContainer)
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            },
        )
        itemsCard.addView(status)
        itemsCard.addView(searchResults)
        root.addView(itemsCard)
        codeInput.setOnEditorActionListener { view, actionId, event ->
            val enter = actionId == EditorInfo.IME_ACTION_DONE ||
                (event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            if (enter) {
                val value = view.text.toString()
                codeInput.setText("")
                handleCode(value)
                codeInput.requestFocus()
            }
            enter
        }

        root.addView(sectionTitle("Lista para mover"))
        root.addView(cartBox)
        root.addView(summaryBox)
        root.addView(reason)
        moveButton = primaryButton("Mover 0 itens") {
            executeLocationTransfer(reason.text.toString(), status) { render() }
        }
        root.addView(moveButton)
        root.addView(resultBox)
        root.addView(historyBox)
        showContent(root)
        render()

        runAsync {
            val result = VpsApiClient(token.orEmpty()).get("/stock-locations/locations")
            runOnUiThread {
                if (currentScreen != SCREEN_LOCATION_TRANSFER) return@runOnUiThread
                result.fold(
                    onSuccess = { body ->
                        moveLocations = runCatching { StockLocationBox.parseList(body) }.getOrDefault(emptyList())
                            .sortedWith(compareBy<StockLocationBox> { it.boxNumber ?: Int.MAX_VALUE }.thenBy { it.displayName })
                        // Restaura a escolha depois de girar a tela ou voltar ao app.
                        moveOrigin = moveOrigin?.let { o -> moveLocations.firstOrNull { it.id == o.id } ?: o }
                        moveDestination = moveDestination?.let { d -> moveLocations.firstOrNull { it.id == d.id } ?: d }
                        if (moveOrigin == null) setStatus("${moveLocations.size} locais. Escolha a origem.")
                        render()
                        moveOrigin?.let(::loadOrigin)
                        moveDestination?.let(::loadDestination)
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Não foi possível carregar os locais.") },
                )
            }
        }
    }

    private fun renderMoveSummary(summaryBox: LinearLayout, moveButton: Button) {
        summaryBox.removeAllViews()
        val total = LocationTransferRules.totalItems(moveLines)
        val problem = LocationTransferRules.blockingProblem(moveOrigin?.id, moveDestination?.id, moveLines)
        val phones = moveLines.count { it.kind == TransferLineKind.UNIT }
        val products = moveLines.count { it.kind == TransferLineKind.PRODUCT }
        if (moveLines.isNotEmpty()) {
            val cardView = sectionCard("Resumo")
            cardView.addView(text("${moveOrigin?.displayName ?: "?"}  →  ${moveDestination?.displayName ?: "?"}", 16, pal.text))
            cardView.addView(chipRow(
                chip("$total item(ns)", MdvPalette.Tone.PRIMARY),
                chip("$products acessório(s)", MdvPalette.Tone.NEUTRAL),
                chip("$phones celular(es)", MdvPalette.Tone.VIOLET),
            ))
            if (problem != null) cardView.addView(text(problem, 14, pal.danger))
            summaryBox.addView(cardView)
        }
        moveButton.text = if (total == 1) "Mover 1 item" else "Mover $total itens"
        moveButton.isEnabled = problem == null
    }

    private fun executeLocationTransfer(reasonText: String, status: TextView, onDone: () -> Unit) {
        val origin = moveOrigin
        val destination = moveDestination
        val lines = moveLines
        val problem = LocationTransferRules.blockingProblem(origin?.id, destination?.id, lines)
        if (problem != null || origin == null || destination == null) {
            status.text = problem ?: "Escolha origem e destino."
            status.setTextColor(pal.danger)
            return
        }
        if (destination.depositId.isBlank() || origin.depositId.isBlank()) {
            status.text = "Local sem depósito válido."
            status.setTextColor(pal.danger)
            return
        }
        val reason = reasonText.trim().ifBlank { "Transferência entre locais pelo aplicativo Android" }
        status.setTextColor(pal.muted)
        status.text = "Movendo 0 de ${lines.size}…"
        moveLines = emptyList()
        runAsync {
            val client = VpsApiClient(token.orEmpty())
            var unauthorized: Throwable? = null
            val results = lines.mapIndexed { index, line ->
                runOnUiThread { status.text = "Movendo ${index + 1} de ${lines.size}: ${line.name}" }
                val response = if (line.kind == TransferLineKind.UNIT) {
                    client.post(
                        "/admin/units/transfers",
                        JSONObject()
                            .put("identifiers", JSONArray().put(line.identifier))
                            .put("to_deposit_id", destination.depositId)
                            .put("to_location_id", destination.id)
                            .put("reason", reason),
                    )
                } else {
                    client.post(
                        "/stock-locations/transfers",
                        JSONObject()
                            .put("product_id", line.productId)
                            .put("from_deposit_id", origin.depositId)
                            .put("from_location_id", origin.id)
                            .put("to_deposit_id", destination.depositId)
                            .put("to_location_id", destination.id)
                            .put("quantity", line.quantity)
                            .put("reason", reason)
                            .put("notes", "Origem: ${origin.displayName}; destino: ${destination.displayName}"),
                    )
                }
                response.fold(
                    onSuccess = { body ->
                        val skipped = if (line.kind == TransferLineKind.UNIT) {
                            runCatching {
                                val json = JSONObject(body)
                                (json.optJSONArray("moved")?.length() ?: 0) == 0 &&
                                    (json.optJSONArray("skipped")?.length() ?: 0) > 0
                            }.getOrDefault(false)
                        } else false
                        line.copy(result = TransferLineResult.OK, message = if (skipped) "Já estava no destino." else "")
                    },
                    onFailure = { error ->
                        if (VpsApiClient.isUnauthorized(error)) unauthorized = error
                        line.copy(result = TransferLineResult.ERROR, message = error.message ?: "Falha")
                    },
                )
            }
            runOnUiThread {
                val ok = results.count { it.result == TransferLineResult.OK }
                val failed = results.size - ok
                moveLastResult = results
                moveLines = emptyList()
                val history = TransferHistoryEntry(
                    atMillis = System.currentTimeMillis(),
                    origin = origin.displayName,
                    destination = destination.displayName,
                    okCount = ok,
                    failCount = failed,
                    items = results.map { line ->
                        val mark = if (line.result == TransferLineResult.OK) "✓" else "✕"
                        if (line.kind == TransferLineKind.UNIT) "$mark ${line.name} · IMEI ${line.identifier}"
                        else "$mark ${line.quantity}× ${line.name}"
                    },
                )
                sessionPreferences.edit()
                    .putString(
                        LOCATION_TRANSFER_HISTORY_KEY,
                        TransferHistoryEntry.prepend(sessionPreferences.getString(LOCATION_TRANSFER_HISTORY_KEY, null), history),
                    )
                    .apply()
                Toast.makeText(
                    this,
                    if (failed == 0) "$ok item(ns) movido(s) para ${destination.displayName}." else "$ok ok · $failed com erro.",
                    Toast.LENGTH_LONG,
                ).show()
                unauthorized?.let { handleProtectedApiFailure(it, status, "Sessão recusada.") }
                if (currentScreen == SCREEN_LOCATION_TRANSFER) {
                    // Recarrega a tela para ler os saldos novos de origem e destino.
                    showLocationTransfer()
                } else {
                    onDone()
                }
            }
        }
    }

    private fun showLocationPicker(
        title: String,
        locations: List<StockLocationBox>,
        onPick: (StockLocationBox) -> Unit,
    ) {
        if (locations.isEmpty()) {
            Toast.makeText(this, "Carregando locais… tente de novo.", Toast.LENGTH_SHORT).show()
            return
        }
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), 0, dp(16), dp(8))
        }
        val query = field("Pesquisar local por nome ou código").apply {
            (layoutParams as LinearLayout.LayoutParams).setMargins(dp(16), dp(8), dp(16), dp(8))
        }
        val filter = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, STOCK_LOCATION_FILTER_LABELS)
        }
        lateinit var dialog: AlertDialog
        val renderList = {
            list.removeAllViews()
            filterStockLocations(locations, query.text.toString(), filter.selectedItemPosition).take(80).forEach { location ->
                list.addView(card(location.displayName, location.description ?: "", R.drawable.ic_map_marker_outline) {
                    dialog.dismiss()
                    onPick(location)
                })
            }
            if (list.childCount == 0) list.addView(text("Nenhum local encontrado.", 14, pal.subtle))
        }
        query.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = renderList()
            override fun afterTextChanged(s: Editable?) = Unit
        })
        filter.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = renderList()
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(pal.bg)
            addView(query)
            addView(filter, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                setMargins(dp(16), 0, dp(16), dp(8))
            })
            addView(ScrollView(this@MainActivity).apply { addView(list) },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(420)))
        }
        dialog = AlertDialog.Builder(this)
            .setTitle("Escolher ${title.lowercase(Locale.forLanguageTag("pt-BR"))}")
            .setView(content)
            .setNegativeButton("Fechar", null)
            .create()
        renderList()
        dialog.show()
    }

    private fun locationToState(location: StockLocationBox): String = JSONObject()
        .put("id", location.id)
        .put("deposit_id", location.depositId)
        .put("name", location.name)
        .put("code", location.code)
        .put("description", location.description)
        .toString()

    private fun locationFromState(value: String): StockLocationBox? =
        runCatching { StockLocationBox.parseOne(value) }.getOrNull()

    private fun unitStatusWord(status: String): String = when (status) {
        "sold" -> "vendido"
        "reserved" -> "reservado"
        "defective" -> "com defeito"
        "returned" -> "devolvido"
        "in_transit" -> "em trânsito"
        else -> status.ifBlank { "indisponível" }
    }

    private fun showCreateStockLocationDialog(
        preferredDepositId: String?,
        onCreated: (StockLocationBox) -> Unit,
    ) {
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
        }
        val nameInput = field("Nome do local (ex.: Caixa 12, Prateleira A)")
        val codeInput = field("Código (opcional)")
        val depositLabel = text("Depósito", 14, pal.muted)
        val depositSpinner = Spinner(this)
        val dialogStatus = text("Carregando depósitos…", 13, pal.muted)
        form.addView(nameInput)
        form.addView(codeInput)
        form.addView(depositLabel)
        form.addView(depositSpinner)
        form.addView(dialogStatus)
        var deposits = emptyList<Pair<String, String>>()

        val dialog = AlertDialog.Builder(this)
            .setTitle("Criar local de estoque")
            .setView(form)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Criar local", null)
            .create()
        dialog.setOnShowListener {
            val createButton = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            createButton.isEnabled = false
            createButton.setOnClickListener {
                val name = nameInput.text.toString().trim()
                val depositId = deposits.getOrNull(depositSpinner.selectedItemPosition)?.first
                when {
                    name.isBlank() -> dialogStatus.text = "Informe o nome do local."
                    depositId.isNullOrBlank() -> dialogStatus.text = "Selecione o depósito do local."
                    else -> {
                        createButton.isEnabled = false
                        dialogStatus.text = "Criando local…"
                        val payload = JSONObject()
                            .put("deposit_id", depositId)
                            .put("name", name)
                            .put("code", codeInput.text.toString().trim())
                            .put("description", JSONObject.NULL)
                            .put("is_default", false)
                        runAsync {
                            VpsApiClient(token.orEmpty())
                                .post("/stock-locations/locations", payload)
                                .fold(
                                    onSuccess = { body ->
                                        val created = runCatching { StockLocationBox.parseOne(body) }.getOrNull()
                                        runOnUiThread {
                                            if (created == null || created.id.isBlank()) {
                                                createButton.isEnabled = true
                                                dialogStatus.text = "Local criado, mas a resposta veio incompleta. Atualize a lista."
                                            } else {
                                                dialog.dismiss()
                                                onCreated(created)
                                            }
                                        }
                                    },
                                    onFailure = { error ->
                                        runOnUiThread {
                                            createButton.isEnabled = true
                                            dialogStatus.text = error.message ?: "Não foi possível criar o local."
                                        }
                                    },
                                )
                        }
                    }
                }
            }
            runAsync {
                VpsApiClient(token.orEmpty()).get("/stock-locations/deposits").fold(
                    onSuccess = { body ->
                        val loaded = runCatching {
                            val array = org.json.JSONArray(body)
                            buildList {
                                for (index in 0 until array.length()) {
                                    val json = array.getJSONObject(index)
                                    val id = json.optString("id")
                                    if (id.isNotBlank()) add(id to json.optString("name", "Depósito"))
                                }
                            }
                        }.getOrDefault(emptyList())
                        runOnUiThread {
                            deposits = loaded
                            depositSpinner.adapter = ArrayAdapter(
                                this@MainActivity,
                                android.R.layout.simple_spinner_dropdown_item,
                                loaded.map { it.second },
                            )
                            val preferred = loaded.indexOfFirst { it.first == preferredDepositId }
                            if (preferred >= 0) depositSpinner.setSelection(preferred)
                            if (loaded.size <= 1) {
                                depositLabel.visibility = View.GONE
                                depositSpinner.visibility = View.GONE
                            }
                            createButton.isEnabled = loaded.isNotEmpty()
                            dialogStatus.text = if (loaded.isEmpty()) {
                                "Nenhum depósito ativo encontrado."
                            } else {
                                ""
                            }
                        }
                    },
                    onFailure = { error ->
                        runOnUiThread {
                            dialogStatus.text = error.message ?: "Não foi possível carregar os depósitos."
                        }
                    },
                )
            }
        }
        dialog.show()
    }


    // ---- 0.17.0: Leitor do PC (API v1.2.1113, /admin/leitor-pc/etiqueta) ----
    // Dono: "para ler o código de barras está impossível [no site], use o mesmo método que usamos para movimentar estoque".
    // O leitor do Google lê os códigos da etiqueta; foto (câmera ou galeria) lê códigos + texto. Faltou um campo: digitar,
    // escanear só ele ou tirar outra foto. "Mandar para a tela do MdV" põe cada valor no seu campo da tela aberta no PC.

    private fun pcReaderSnapshot(): Map<PcReaderRole, String> = pcReaderValues.filterValues { it.isNotBlank() }

    private fun showPcReader(message: String? = null) {
        currentScreen = SCREEN_PC_READER
        val root = screen()
        root.addView(back("Leitor do PC") { showDashboard() })
        root.addView(header("Leitor do PC", "Lê a etiqueta e manda para a tela do MdV aberta no PC (mesmo login)."))
        val status = text(message.orEmpty(), 15, pal.muted)

        val readCard = sectionCard()
        readCard.addView(primaryButton("Escanear códigos da etiqueta") {
            ensureCameraPermission(status) { scanPcReaderLoop(null) }
        }.apply {
            setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_barcode_scan, 0, 0, 0)
            compoundDrawablePadding = dp(8)
        })
        readCard.addView(text("Lê um código por vez e já abre o próximo. Volte quando terminar.", 13, pal.muted))
        readCard.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(button("Foto da etiqueta") { ensureCameraPermission(status) { launchPcReaderPhoto(status) } },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
            addView(button("Da galeria") { launchPcReaderGallery() },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        })
        root.addView(readCard)

        root.addView(sectionTitle("Campos"))
        val values = pcReaderSnapshot()
        PcReaderRole.entries.forEach { role -> root.addView(pcReaderRow(role, values[role].orEmpty(), status)) }

        val missing = PcReaderRules.missing(values)
        if (values.isNotEmpty() && missing.isNotEmpty()) {
            root.addView(text("Falta: ${missing.joinToString(", ") { it.label }}. Digite, escaneie só o campo ou tire outra foto.", 14, pal.warning))
        }
        root.addView(primaryButton("Mandar para a tela do MdV") { sendPcReader(status) }.apply { isEnabled = values.isNotEmpty() })
        root.addView(outlinedButton("Limpar tudo") { pcReaderValues.clear(); showPcReader() })
        root.addView(status)
        showContent(root)
    }

    private fun pcReaderRow(role: PcReaderRole, value: String, status: TextView) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(12), dp(16), dp(4))
        surface(pal.surface)
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) }
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(text(role.label, 16, pal.text).apply { setPadding(0, 0, dp(8), 0) })
            addView(chip(if (value.isBlank()) "falta" else "ok", if (value.isBlank()) MdvPalette.Tone.WARNING else MdvPalette.Tone.SUCCESS))
        })
        val input = field(if (role == PcReaderRole.SERIAL) "Digite o serial" else "Digite o ${role.label}").apply {
            setText(value)
            inputType = if (role == PcReaderRole.SERIAL) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS else InputType.TYPE_CLASS_NUMBER
            imeOptions = EditorInfo.IME_ACTION_DONE
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
                override fun afterTextChanged(s: Editable?) {
                    val v = s?.toString()?.trim().orEmpty()
                    if (v.isEmpty()) pcReaderValues.remove(role) else pcReaderValues[role] = v
                }
            })
        }
        addView(input)
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(button("Escanear este") {
                ensureCameraPermission(status) {
                    launchScanner { v ->
                        pcReaderValues[role] = v.trim()
                        showPcReader("${role.label} lido.")
                    }
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) })
            addView(outlinedButton("Limpar") { pcReaderValues.remove(role); showPcReader() },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        })
    }

    /** Escaneia e abre o próximo até completar IMEI 1, IMEI 2, serial e EAN ou a pessoa voltar. */
    private fun scanPcReaderLoop(lastMessage: String?) {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(
            Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_CODE_128, Barcode.FORMAT_CODE_39,
            Barcode.FORMAT_UPC_A, Barcode.FORMAT_UPC_E, Barcode.FORMAT_ITF, Barcode.FORMAT_QR_CODE, Barcode.FORMAT_DATA_MATRIX,
        ).build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { barcode ->
                val value = barcode.rawValue?.trim().orEmpty()
                val role = PcReaderRules.roleFor(value, pcReaderSnapshot())
                val msg = when {
                    value.isEmpty() -> "Não li nada."
                    role == null -> "Ignorado (repetido ou não é IMEI/serial/EAN): $value"
                    else -> { pcReaderValues[role] = value; "${role.label}: $value" }
                }
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
                if (PcReaderRules.missing(pcReaderSnapshot()).isEmpty()) showPcReader("Todos os campos lidos.")
                else scanPcReaderLoop(msg)
            }
            .addOnCanceledListener { showPcReader(lastMessage) }
            .addOnFailureListener { error -> showPcReader("Não foi possível abrir o leitor: ${error.message}") }
    }

    private fun launchPcReaderPhoto(status: TextView) {
        val dir = File(cacheDir, "leitor-pc").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val photo = File(dir, "etiqueta-${System.currentTimeMillis()}.jpg")
        val uri = FileProvider.getUriForFile(this, "$packageName.files", photo)
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            clipData = ClipData.newRawUri("Etiqueta", uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        if (intent.resolveActivity(packageManager) == null) { status.text = "Nenhum aplicativo de câmera foi encontrado."; return }
        pendingPcReaderPhoto = photo
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQUEST_PC_READER_PHOTO)
    }

    private fun launchPcReaderGallery() {
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply { type = "image/*"; addCategory(Intent.CATEGORY_OPENABLE) }
        @Suppress("DEPRECATION")
        startActivityForResult(Intent.createChooser(intent, "Escolher a foto da etiqueta"), REQUEST_PC_READER_GALLERY)
    }

    /** Foto (arquivo ou galeria): códigos de barras primeiro, depois o texto, só nos campos vazios. */
    private fun readPcReaderImage(load: () -> android.graphics.Bitmap?) {
        val root = screen()
        root.addView(back("Leitor do PC") { showPcReader() })
        root.addView(header("Lendo a foto…", "Códigos de barras e texto da etiqueta."))
        showContent(root)
        runAsync {
            val result = runCatching {
                val bitmap = load() ?: error("Não consegui abrir a foto.")
                val image = InputImage.fromBitmap(bitmap, 0)
                val codes = Tasks.await(BarcodeScanning.getClient().process(image)).mapNotNull { it.rawValue?.trim() }.filter { it.isNotEmpty() }
                val texto = runCatching { Tasks.await(TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).process(image)).text }.getOrDefault("")
                bitmap.recycle()
                codes to texto
            }
            runOnUiThread {
                result.fold(
                    onSuccess = { (codes, texto) ->
                        val before = pcReaderSnapshot()
                        val merged = PcReaderRules.fillFromText(texto, PcReaderRules.fillFromBarcodes(codes, before))
                        pcReaderValues.clear(); pcReaderValues.putAll(merged)
                        val novos = merged.keys.count { before[it].isNullOrBlank() }
                        val falta = PcReaderRules.missing(merged)
                        showPcReader(
                            if (novos == 0) "Não achei nada novo na foto. Tente mais perto e com luz, ou escaneie o campo."
                            else if (falta.isEmpty()) "Li todos os campos. Confira e mande."
                            else "Li $novos campo(s). Falta: ${falta.joinToString(", ") { it.label }}.",
                        )
                    },
                    onFailure = { showPcReader(it.message ?: "Não consegui ler a foto.") },
                )
            }
        }
    }

    private fun decodeScaled(open: () -> java.io.InputStream?, maxSide: Int = 3000): android.graphics.Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open()?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > maxSide) sample *= 2
        val bitmap = open()?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: return null
        // a câmera grava a foto deitada e marca a rotação no EXIF
        val degrees = runCatching {
            open()?.use { stream ->
                when (android.media.ExifInterface(stream).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1)) {
                    6 -> 90; 3 -> 180; 8 -> 270; else -> 0
                }
            } ?: 0
        }.getOrDefault(0)
        if (degrees == 0) return bitmap
        val m = android.graphics.Matrix().apply { postRotate(degrees.toFloat()) }
        return android.graphics.Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, m, true).also { if (it !== bitmap) bitmap.recycle() }
    }

    private fun sendPcReader(status: TextView) {
        val values = pcReaderSnapshot()
        val body = PcReaderRules.payload(values)
        if (body.isEmpty()) { status.text = "Leia ou digite pelo menos um campo."; return }
        val bad = body.entries.firstOrNull { !PcReaderRules.isSendable(it.value) }
        if (bad != null) { status.text = "Valor com caractere que o PC não aceita em ${bad.key}."; return }
        status.text = "Mandando…"
        val accessToken = token.orEmpty()
        runAsync {
            val result = VpsApiClient(accessToken).post("/admin/leitor-pc/etiqueta", JSONObject(body))
            runOnUiThread {
                if (currentScreen != SCREEN_PC_READER) return@runOnUiThread
                result.fold(
                    onSuccess = { response ->
                        val telas = runCatching { JSONObject(response).optInt("telas", 0) }.getOrDefault(0)
                        if (telas <= 0) {
                            status.text = "Nenhuma tela do MdV aberta no PC. Abra a tela (ex.: Entrada → Bipar) com o mesmo login e mande de novo."
                        } else {
                            pcReaderValues.clear()
                            showPcReader("✅ Mandado para a tela do MdV. Pode ler o próximo aparelho.")
                        }
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Não foi possível mandar para o PC.") },
                )
            }
        }
    }

    // ---- 0.16.0: Devoluções (API v1.2.1015, /admin/devolucoes) ----

    /** Atualiza a linha do card da tela inicial com quantos pedidos estão a caminho. Falha = card como está. */
    private fun loadReturnsOnTheWayCount(returnsCard: LinearLayout) {
        val accessToken = token.orEmpty()
        runAsync {
            val result = VpsApiClient(accessToken).get("/admin/devolucoes/a-caminho")
            val total = result.getOrNull()?.let { runCatching { ReturnOnTheWay.parseList(it).size }.getOrNull() } ?: return@runAsync
            runOnUiThread {
                if (currentScreen != SCREEN_DASHBOARD || total <= 0) return@runOnUiThread
                val textColumn = returnsCard.getChildAt(1) as? LinearLayout ?: return@runOnUiThread
                (textColumn.getChildAt(1) as? TextView)?.text = if (total == 1) "1 pedido a caminho." else "$total pedidos a caminho."
                returnsCard.addView(chip("$total", MdvPalette.Tone.WARNING), returnsCard.childCount - 1)
            }
        }
    }

    private fun showReturns() {
        currentScreen = SCREEN_RETURNS
        currentReturnQuery = null
        val root = screen()
        root.addView(back("Devoluções") { showDashboard() })
        root.addView(header("Devoluções", "O pacote voltou? Leia o QR da etiqueta."))
        val status = text("", 15, pal.muted)
        val findCard = sectionCard()
        findCard.addView(primaryButton("Ler QR da etiqueta") {
            ensureCameraPermission(status) {
                launchScanner { value -> openReturnSearch(MarketplaceReturnRules.queryFromScan(value)) }
            }
        }.apply {
            setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_qrcode_scan, 0, 0, 0)
            compoundDrawablePadding = dp(8)
        })
        findCard.addView(text("Sem QR? Digite:", 14, pal.muted).apply { setPadding(0, dp(4), 0, dp(6)) })
        val query = field("Código, pedido ou rastreio").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            imeOptions = EditorInfo.IME_ACTION_SEARCH
        }
        val search = {
            val q = query.text.toString().trim()
            if (q.length < 4) status.text = "Digite pelo menos 4 letras ou números." else openReturnSearch(q)
        }
        query.setOnEditorActionListener { _, actionId, _ -> if (actionId == EditorInfo.IME_ACTION_SEARCH) { search(); true } else false }
        findCard.addView(query)
        findCard.addView(button("Buscar") { search() })
        findCard.addView(status)
        root.addView(findCard)

        root.addView(sectionTitle("A caminho"))
        val onTheWay = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        onTheWay.addView(text("Carregando…", 14, pal.muted))
        root.addView(onTheWay)
        root.addView(sectionTitle("Recentes"))
        val recent = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        recent.addView(text("Carregando…", 14, pal.muted))
        root.addView(recent)
        showContent(root)

        val accessToken = token.orEmpty()
        runAsync {
            val client = VpsApiClient(accessToken)
            val way = client.get("/admin/devolucoes/a-caminho")
            val last = client.get("/admin/devolucoes?limite=20")
            runOnUiThread {
                if (currentScreen != SCREEN_RETURNS) return@runOnUiThread
                onTheWay.removeAllViews()
                way.fold(
                    onSuccess = { body ->
                        val list = runCatching { ReturnOnTheWay.parseList(body) }.getOrDefault(emptyList())
                        if (list.isEmpty()) onTheWay.addView(text("Nenhum pedido esperando devolução.", 14, pal.muted))
                        list.forEach { x ->
                            val detail = listOfNotNull(
                                x.canalNome,
                                x.sku?.let { sku -> "SKU $sku" + (x.quantidade?.let { q -> " · $q un." } ?: "") },
                                x.desde.takeIf { it.isNotBlank() }?.let { "desde $it" },
                            ).joinToString("\n")
                            onTheWay.addView(card("Pedido ${x.pedido}", detail, R.drawable.ic_package_variant_closed, MdvPalette.Tone.WARNING) {
                                openReturnSearch(x.codigo)
                            })
                        }
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Falha ao carregar as devoluções.") },
                )
                recent.removeAllViews()
                last.fold(
                    onSuccess = { body ->
                        val list = runCatching { ReturnRecent.parseList(body) }.getOrDefault(emptyList())
                        if (list.isEmpty()) recent.addView(text("Nenhuma devolução conferida ainda.", 14, pal.muted))
                        list.forEach { r -> recent.addView(returnRecentCard(r)) }
                    },
                    onFailure = { recent.addView(text(it.message ?: "Falha ao carregar.", 14, pal.muted)) },
                )
            }
        }
    }

    private fun returnRecentCard(r: ReturnRecent) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(6))
        surface(pal.surface)
        addView(text("Pedido ${r.pedido}", 16, pal.text).apply { setPadding(0, 0, 0, dp(2)) })
        addView(text("${r.canalNome}\nSKU ${r.sku} · ${r.quantidade} un.", 14, pal.muted).apply { setPadding(0, 0, 0, dp(6)) })
        addView(chipRow(
            chip(r.label, when { r.status == "erro" -> MdvPalette.Tone.DANGER; r.destino == "estoque" -> MdvPalette.Tone.SUCCESS; else -> MdvPalette.Tone.NEUTRAL }),
            chip(listOf(r.por, r.quando).filter { it.isNotBlank() }.joinToString(" · "), MdvPalette.Tone.NEUTRAL),
        ))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) }
    }

    /** Busca pelo que foi lido/digitado: 1 pedido abre direto; vários, escolhe; nenhum, avisa. */
    private fun openReturnSearch(q: String) {
        currentScreen = SCREEN_RETURN_ORDER
        currentReturnQuery = q
        val root = screen()
        root.addView(back("Devoluções") { showReturns() })
        root.addView(header("Devolução", q))
        val status = text("Procurando o pedido…", 15, pal.muted)
        root.addView(status)
        showContent(root)
        val accessToken = token.orEmpty()
        runAsync {
            val result = VpsApiClient(accessToken).get("/admin/devolucoes/buscar?q=" + URLEncoder.encode(q, "UTF-8"))
            runOnUiThread {
                if (currentScreen != SCREEN_RETURN_ORDER || currentReturnQuery != q) return@runOnUiThread
                result.fold(
                    onSuccess = { body ->
                        val orders = runCatching { ReturnOrder.parseSearch(body) }.getOrDefault(emptyList())
                        when (orders.size) {
                            0 -> status.text = "Nenhum pedido encontrado para \"$q\".\nConfira o código ou digite o nº do pedido."
                            1 -> showReturnOrder(orders.first())
                            else -> {
                                status.text = "${orders.size} pedidos batem com \"$q\".\nEscolha o pedido."
                                orders.forEach { o ->
                                    root.addView(card("Pedido ${o.pedido}", "${o.canalNome}\n${o.itens.size} item(ns) · ${o.data}", R.drawable.ic_package_variant_closed) {
                                        currentReturnQuery = o.codigo
                                        showReturnOrder(o)
                                    })
                                }
                            }
                        }
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Falha ao buscar o pedido.") },
                )
            }
        }
    }

    private fun showReturnOrder(order: ReturnOrder) {
        currentScreen = SCREEN_RETURN_ORDER
        val root = screen()
        root.addView(back("Devoluções") { showReturns() })
        root.addView(header("Pedido ${order.pedido}", order.canalNome))
        val info = sectionCard()
        info.addView(chipRow(
            chip(order.canalNome, if (order.canal.startsWith("shopee")) MdvPalette.Tone.SHOPEE else MdvPalette.Tone.INFO),
            chip(if (order.pendentes == 0) "Tudo destinado" else "${order.pendentes} para destinar",
                if (order.pendentes == 0) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.WARNING),
        ))
        info.addView(text(listOfNotNull(
            "Código: ${order.codigo}",
            order.status.takeIf { it.isNotBlank() }?.let { "Situação: $it" },
            order.data.takeIf { it.isNotBlank() }?.let { "Data: $it" },
            order.rastreio?.let { "Rastreio: $it" },
        ).joinToString("\n"), 14, pal.muted))
        root.addView(info)
        val status = text("", 15, pal.muted)
        root.addView(sectionTitle("Itens"))
        order.itens.forEach { item -> root.addView(returnItemCard(order, item, status)) }
        if (order.itens.isEmpty()) root.addView(text("A venda não trouxe itens com SKU.", 14, pal.muted))
        root.addView(status)
        showContent(root)
    }

    private fun returnItemCard(order: ReturnOrder, item: ReturnItem, status: TextView) = sectionCard().apply {
        addView(text(item.nome, 17, pal.text).apply { setPadding(0, 0, 0, dp(2)) })
        addView(text(listOfNotNull(
            "SKU ${item.sku} · ${item.quantidade} un.",
            item.variacao.takeIf { it.isNotBlank() },
        ).joinToString("\n"), 14, pal.muted).apply { setPadding(0, 0, 0, dp(6)) })
        val done = item.done
        addView(chipRow(
            chip(item.situacaoCurta.removeSuffix("."), when (item.situacao) {
                "fora" -> MdvPalette.Tone.WARNING
                "voltou" -> MdvPalette.Tone.SUCCESS
                "celular" -> MdvPalette.Tone.INFO
                else -> MdvPalette.Tone.NEUTRAL
            }),
        ))
        if (item.situacaoTexto.isNotBlank()) addView(text(item.situacaoTexto, 14, pal.muted))
        if (done != null) {
            addView(chipRow(chip(done.label, when {
                done.status == "erro" -> MdvPalette.Tone.DANGER
                done.destino == "estoque" -> MdvPalette.Tone.SUCCESS
                else -> MdvPalette.Tone.NEUTRAL
            })))
            done.por?.let { addView(text("Por $it", 13, pal.muted)) }
        }
        if (item.canDestine || item.canRetry) {
            addView(primaryButton("Voltar ao estoque") { confirmReturnDestination(order, item, "estoque", status) })
            addView(outlinedButton("Não volta (avariado)") { confirmReturnDestination(order, item, "avariado", status) })
        }
    }

    private fun confirmReturnDestination(order: ReturnOrder, item: ReturnItem, destino: String, status: TextView) {
        val what = if (destino == "estoque") "Voltar ao estoque" else "Não volta (avariado)"
        val detail = if (destino == "estoque") "Chegou bom.\nO estoque volta pelo canal do pedido." else "Chegou avariado.\nNão volta a vender."
        AlertDialog.Builder(this)
            .setTitle("Confirmar devolução")
            .setMessage("${item.nome}\nSKU ${item.sku} · ${item.quantidade} un.\n\n$what\n$detail\n\nNão dá para desfazer pelo app.")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton(what) { _, _ -> destineReturnItem(order, item, destino, status) }
            .show()
    }

    private fun destineReturnItem(order: ReturnOrder, item: ReturnItem, destino: String, status: TextView) {
        status.text = "Enviando…"
        val accessToken = token.orEmpty()
        runAsync {
            val payload = JSONObject()
                .put("canal", order.canal)
                .put("pedido", order.pedido)
                .put("sku", item.sku)
                .put("destino", destino)
            val result = VpsApiClient(accessToken).post("/admin/devolucoes/destinar", payload)
            runOnUiThread {
                if (currentScreen != SCREEN_RETURN_ORDER) return@runOnUiThread
                result.fold(
                    onSuccess = { body ->
                        val updated = runCatching { ReturnOrder.parseDestined(body) }.getOrNull()
                        Toast.makeText(this, if (destino == "estoque") "Voltou ao estoque." else "Marcado como avariado.", Toast.LENGTH_LONG).show()
                        if (updated != null) showReturnOrder(updated) else currentReturnQuery?.let { openReturnSearch(it) }
                    },
                    onFailure = { handleProtectedApiFailure(it, status, "Falha ao destinar o item.") },
                )
            }
        }
    }

    private fun showLabels() {
        currentScreen = SCREEN_LABELS
        val root = screen()
        root.addView(back("Imprimir etiquetas") { showDashboard() })
        root.addView(header("Imprimir etiquetas", "Busque o produto.\nConfira a prévia e imprima."))
        root.addView(card("Etiqueta avulsa", "Texto livre, sem produto.", R.drawable.ic_tag_text_outline, MdvPalette.Tone.VIOLET) { showCustomLabel() })

        val printerCard = sectionCard("Impressora")
        root.addView(printerCard)
        printerCard.addView(text("Perfil da impressora", 15, pal.muted))
        val printerProfiles = PrinterProfile.entries
        val profileSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                printerProfiles,
            )
            setSelection(printerProfiles.indexOf(activePrinterProfile))
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(
                    parent: AdapterView<*>?,
                    view: View?,
                    position: Int,
                    id: Long,
                ) {
                    val selectedProfile = printerProfiles[position]
                    if (selectedProfile != activePrinterProfile) {
                        switchPrinterProfile(selectedProfile)
                        showLabels()
                    }
                }

                override fun onNothingSelected(parent: AdapterView<*>?) = Unit
            }
        }
        printerCard.addView(profileSpinner)

        if (activePrinterProfile == PrinterProfile.GENERIC_ESC_POS) {
            printerCard.addView(text("Impressora Bluetooth pareada", 15, pal.muted))
            val pairedDevices = if (hasBluetoothPermission()) {
                genericPrinterClient.pairedDevices()
            } else {
                emptyList()
            }
            if (pairedDevices.isEmpty()) {
                printerCard.addView(
                    text(
                        if (hasBluetoothPermission()) {
                            "Nenhuma impressora pareada. Faça o pareamento nas configurações Bluetooth do celular."
                        } else {
                            "Autorize dispositivos próximos para listar as impressoras pareadas."
                        },
                        14,
                        pal.danger,
                    ),
                )
            } else {
                val deviceSpinner = Spinner(this).apply {
                    adapter = ArrayAdapter(
                        this@MainActivity,
                        android.R.layout.simple_spinner_dropdown_item,
                        pairedDevices,
                    )
                    val selectedIndex = pairedDevices.indexOfFirst {
                        it.address == genericPrinterClient.selectedDeviceAddress
                    }.coerceAtLeast(0)
                    setSelection(selectedIndex)
                    onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                        override fun onItemSelected(
                            parent: AdapterView<*>?,
                            view: View?,
                            position: Int,
                            id: Long,
                        ) {
                            val selectedDevice = pairedDevices[position]
                            if (selectedDevice.address != genericPrinterClient.selectedDeviceAddress) {
                                genericPrinterClient.close()
                                genericPrinterClient.selectedDeviceAddress = selectedDevice.address
                                sessionPreferences.edit()
                                    .putString(GENERIC_PRINTER_ADDRESS_KEY, selectedDevice.address)
                                    .apply()
                            }
                        }

                        override fun onNothingSelected(parent: AdapterView<*>?) = Unit
                    }
                }
                printerCard.addView(deviceSpinner)
            }
            printerCard.addView(
                text(
                    "Compatível com impressoras térmicas Bluetooth clássicas que aceitam ESC/POS.",
                    13,
                    pal.subtle,
                ),
            )
        }

        val printerRow = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, 0, 0, dp(12))
        }
        val indicator = PrinterStatusView(this).also {
            it.setState(printerClient.state)
            printerIndicator = it
        }
        val printerText = text(currentPrinterMessage, 15, pal.muted).also {
            printerStatusText = it
            it.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        printerRow.addView(indicator)
        printerRow.addView(printerText)
        printerCard.addView(printerRow)

        val query = field("SKU, EAN ou código do produto").apply {
            setText(currentLabelProduct?.sku.orEmpty())
        }
        val searchStatus = text("", 14, pal.muted)
        val photo = ImageView(this).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(280)).apply {
                bottomMargin = dp(12)
            }
            scaleType = ImageView.ScaleType.FIT_CENTER
            setPadding(dp(8), dp(8), dp(8), dp(8))
            surface(pal.surfaceVariant, 12)
            contentDescription = "Foto do produto"
        }
        val productDetails = text("Pesquise um produto para montar a etiqueta.", 16, pal.muted)
        val productLink = button("Abrir produto no site") {
            currentLabelProduct?.let { openUrl(it.publicUrl) }
        }.apply { isEnabled = currentLabelProduct != null }

        val productCard = sectionCard("Produto")
        root.addView(productCard)
        productCard.addView(query)
        productCard.addView(primaryButton("Buscar produto para etiqueta") {
            selectProductForLabel(query.text.toString(), searchStatus) { selected ->
                bindLabelProduct(selected, photo, productDetails, productLink)
            }
        })
        productCard.addView(button("Ler QR ou código do produto") {
            ensureCameraPermission(searchStatus) {
                launchScanner { value ->
                    query.setText(value)
                    selectProductForLabel(value, searchStatus) { selected ->
                        bindLabelProduct(selected, photo, productDetails, productLink)
                    }
                }
            }
        })
        productCard.addView(searchStatus)
        productCard.addView(photo)
        productCard.addView(productDetails)
        productCard.addView(productLink)

        val sizes = LabelSize.desktopDefaults
        val sizeSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, sizes)
            setSelection(sizes.indexOf(LabelSize.default))
        }
        val copies = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            setText("1")
            gravity = Gravity.CENTER
            textSize = 16f
            setSelectAllOnFocus(true)
            setOnFocusChangeListener { _, hasFocus ->
                if (hasFocus) post { selectAll() }
            }
            setOnTouchListener { _, event ->
                if (event.action == MotionEvent.ACTION_UP) post { selectAll() }
                false
            }
            layoutParams = LinearLayout.LayoutParams(dp(64), dp(52))
        }
        fun updateCopies(delta: Int) {
            val current = copies.text.toString().toIntOrNull() ?: 1
            copies.setText((current + delta).coerceIn(1, 100).toString())
            copies.selectAll()
        }
        val copiesSelector = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(14)
            }
            addView(Button(this@MainActivity).apply {
                text = "−"
                contentDescription = "Diminuir quantidade"
                setOnClickListener { updateCopies(-1) }
                layoutParams = LinearLayout.LayoutParams(dp(52), dp(52))
            })
            addView(copies)
            addView(Button(this@MainActivity).apply {
                text = "+"
                contentDescription = "Aumentar quantidade"
                setOnClickListener { updateCopies(1) }
                layoutParams = LinearLayout.LayoutParams(dp(52), dp(52))
            })
        }
        val preview = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setPadding(dp(1), dp(1), dp(1), dp(1))
            setBackgroundColor(Color.WHITE)
            elevation = dp(2).toFloat()
            contentDescription = "Pré-visualização da etiqueta"
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(200)).apply {
                bottomMargin = dp(14)
            }
        }
        labelPreview = preview
        fun updatePreview() {
            currentLabelSize = sizeSpinner.selectedItem as LabelSize
            val product = currentLabelProduct
            if (product == null) {
                preview.setImageDrawable(null)
                return
            }
            updatePreviewDimensions(preview, currentLabelSize)
            preview.setImageBitmap(LabelRenderer.render(product, currentLabelSize))
        }
        sizeSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = updatePreview()
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }

        val labelCard = sectionCard("Etiqueta")
        root.addView(labelCard)
        labelCard.addView(text("Tamanho da etiqueta", 15, pal.muted))
        labelCard.addView(sizeSpinner)
        labelCard.addView(text("Quantidade de cópias", 15, pal.muted))
        labelCard.addView(copiesSelector)
        labelCard.addView(
            text(
                if (activePrinterProfile == PrinterProfile.MARKLIFE_P50) {
                    "O intervalo entre etiquetas será localizado automaticamente pela P50."
                } else {
                    "O perfil genérico envia a etiqueta raster e avança o papel pelo comando ESC/POS."
                },
                13,
                pal.subtle,
            ),
        )
        labelCard.addView(
            text(
                "Pré-visualização — esta mesma imagem será enviada à ${activePrinterProfile.shortName}",
                14,
                pal.muted,
            ),
        )
        labelCard.addView(preview)
        val connectButton = button("Conectar à ${activePrinterProfile.shortName}") {
            requestBluetoothAndConnect()
        }.apply {
            visibility = if (
                printerClient.state == PrinterConnectionState.CONNECTED ||
                printerClient.state == PrinterConnectionState.PRINTING
            ) View.GONE else View.VISIBLE
            isEnabled = printerClient.state != PrinterConnectionState.CONNECTING
            if (!isEnabled) text = "Conectando à ${activePrinterProfile.shortName}…"
        }
        printerConnectButton = connectButton
        root.addView(connectButton)
        root.addView(primaryButton("Imprimir etiquetas") {
            val product = currentLabelProduct
            val quantity = copies.text.toString().toIntOrNull()
            when {
                product == null -> searchStatus.text = "Busque e selecione um produto antes de imprimir."
                quantity == null || quantity !in 1..100 -> searchStatus.text = "Informe uma quantidade entre 1 e 100."
                !printerClient.isReady -> {
                    searchStatus.text =
                        "Conectando à ${activePrinterProfile.shortName}. Aguarde o ícone ficar verde e toque em imprimir novamente."
                    requestBluetoothAndConnect()
                }
                else -> {
                    val bitmap = LabelRenderer.render(product, sizeSpinner.selectedItem as LabelSize)
                    preview.setImageBitmap(bitmap)
                    printerClient.print(bitmap, quantity) { result ->
                        runOnUiThread {
                            searchStatus.text = result.fold(
                                onSuccess = {
                                    "$quantity etiqueta(s) enviada(s) para a ${activePrinterProfile.shortName}."
                                },
                                onFailure = { it.message ?: "Falha ao imprimir." },
                            )
                        }
                    }
                }
            }
        })

        currentLabelProduct?.let {
            bindLabelProduct(it, photo, productDetails, productLink)
            updatePreview()
        }
        showContent(root)
        labelPreview = preview
        printerIndicator = indicator
        printerStatusText = printerText
        printerConnectButton = connectButton
        if (
            hasBluetoothPermission() &&
            printerClient.state == PrinterConnectionState.DISCONNECTED &&
            (
                activePrinterProfile == PrinterProfile.MARKLIFE_P50 ||
                    !genericPrinterClient.selectedDeviceAddress.isNullOrBlank()
                )
        ) {
            printerClient.connect()
        }
    }

    private fun showCustomLabel() {
        currentScreen = SCREEN_CUSTOM_LABEL
        val root = screen()
        root.addView(back("Etiqueta avulsa") { showLabels() })
        root.addView(header("Etiqueta avulsa", "Digite qualquer texto.\nO app ajusta o maior tamanho que cabe."))
        val customPrinterCard = sectionCard("Impressora")
        root.addView(customPrinterCard)
        customPrinterCard.addView(
            text(
                "Impressora: ${activePrinterProfile.shortName}. Para trocar o perfil ou o dispositivo, volte à tela anterior.",
                13,
                pal.subtle,
            ),
        )

        val status = text(currentPrinterMessage, 14, pal.muted)
        printerStatusText = status
        val indicator = PrinterStatusView(this).also {
            it.setState(printerClient.state)
            printerIndicator = it
        }
        val printerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(indicator)
            addView(status, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        }
        customPrinterCard.addView(printerRow)

        val customText = EditText(this).apply {
            hint = "Texto da etiqueta"
            setText(currentCustomLabelText)
            inputType = InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            gravity = Gravity.TOP or Gravity.START
            minLines = 4
            maxLines = 12
            textSize = 18f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(14) }
        }
        val sizes = LabelSize.desktopDefaults
        val sizeSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, sizes)
            setSelection(sizes.indexOf(currentLabelSize).coerceAtLeast(0))
        }
        val copies = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            setText("1")
            gravity = Gravity.CENTER
            textSize = 16f
            setSelectAllOnFocus(true)
            layoutParams = LinearLayout.LayoutParams(dp(72), dp(52))
        }
        fun updateCopies(delta: Int) {
            val current = copies.text.toString().toIntOrNull() ?: 1
            copies.setText((current + delta).coerceIn(1, 100).toString())
            copies.selectAll()
        }
        val copiesSelector = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(Button(this@MainActivity).apply {
                text = "−"
                contentDescription = "Diminuir quantidade"
                setOnClickListener { updateCopies(-1) }
                layoutParams = LinearLayout.LayoutParams(dp(52), dp(52))
            })
            addView(copies)
            addView(Button(this@MainActivity).apply {
                text = "+"
                contentDescription = "Aumentar quantidade"
                setOnClickListener { updateCopies(1) }
                layoutParams = LinearLayout.LayoutParams(dp(52), dp(52))
            })
        }
        val preview = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setBackgroundColor(Color.WHITE)
            elevation = dp(2).toFloat()
            contentDescription = "Pré-visualização da etiqueta avulsa"
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(200),
            ).apply { bottomMargin = dp(14) }
        }
        fun updateCustomPreview() {
            currentCustomLabelText = customText.text.toString()
            currentLabelSize = sizeSpinner.selectedItem as LabelSize
            updatePreviewDimensions(preview, currentLabelSize)
            preview.setImageBitmap(
                LabelRenderer.renderCustomText(
                    currentCustomLabelText,
                    currentLabelSize,
                    currentCustomLabelFontPercent,
                ),
            )
        }
        val fontValue = text("Fonte: $currentCustomLabelFontPercent%", 16, pal.text)
        fun updateFont(delta: Int) {
            currentCustomLabelFontPercent =
                (currentCustomLabelFontPercent + delta).coerceIn(40, 100)
            fontValue.text = if (currentCustomLabelFontPercent == 100) {
                "Fonte: 100% — máximo que cabe"
            } else {
                "Fonte: $currentCustomLabelFontPercent%"
            }
            updateCustomPreview()
        }
        val fontSelector = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(Button(this@MainActivity).apply {
                text = "A−"
                contentDescription = "Diminuir fonte"
                setOnClickListener { updateFont(-10) }
                layoutParams = LinearLayout.LayoutParams(dp(72), dp(52))
            })
            addView(fontValue, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            addView(Button(this@MainActivity).apply {
                text = "A+"
                contentDescription = "Aumentar fonte"
                setOnClickListener { updateFont(10) }
                layoutParams = LinearLayout.LayoutParams(dp(72), dp(52))
            })
        }
        customText.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(value: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(value: CharSequence?, start: Int, before: Int, count: Int) = updateCustomPreview()
            override fun afterTextChanged(value: Editable?) = Unit
        })
        sizeSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = updateCustomPreview()
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }

        val customLabelCard = sectionCard("Etiqueta")
        root.addView(customLabelCard)
        customLabelCard.addView(text("Texto", 15, pal.muted))
        customLabelCard.addView(customText)
        customLabelCard.addView(text("Tamanho da etiqueta", 15, pal.muted))
        customLabelCard.addView(sizeSpinner)
        customLabelCard.addView(text("Tamanho da fonte", 15, pal.muted))
        customLabelCard.addView(fontSelector)
        customLabelCard.addView(text("Quantidade de cópias", 15, pal.muted))
        customLabelCard.addView(copiesSelector)
        customLabelCard.addView(text("Pré-visualização — exatamente como será impressa", 14, pal.muted))
        customLabelCard.addView(preview)

        val connectButton = button("Conectar à ${activePrinterProfile.shortName}") {
            requestBluetoothAndConnect()
        }.apply {
            visibility = if (printerClient.isReady) View.GONE else View.VISIBLE
        }
        printerConnectButton = connectButton
        root.addView(connectButton)
        root.addView(primaryButton("Imprimir etiqueta avulsa") {
            val value = customText.text.toString().trim()
            val quantity = copies.text.toString().toIntOrNull()
            when {
                value.isBlank() -> status.text = "Digite o texto da etiqueta."
                quantity == null || quantity !in 1..100 -> status.text = "Informe uma quantidade entre 1 e 100."
                !printerClient.isReady -> {
                    status.text = "Conectando à ${activePrinterProfile.shortName}…"
                    requestBluetoothAndConnect()
                }
                else -> {
                    val bitmap = LabelRenderer.renderCustomText(
                        value,
                        sizeSpinner.selectedItem as LabelSize,
                        currentCustomLabelFontPercent,
                    )
                    preview.setImageBitmap(bitmap)
                    printerClient.print(bitmap, quantity) { result ->
                        runOnUiThread {
                            status.text = result.fold(
                                onSuccess = { "$quantity etiqueta(s) avulsa(s) enviada(s)." },
                                onFailure = { it.message ?: "Falha ao imprimir." },
                            )
                        }
                    }
                }
            }
        })
        showContent(root)
        updateCustomPreview()
        if (
            hasBluetoothPermission() &&
            printerClient.state == PrinterConnectionState.DISCONNECTED &&
            (
                activePrinterProfile == PrinterProfile.MARKLIFE_P50 ||
                    !genericPrinterClient.selectedDeviceAddress.isNullOrBlank()
                )
        ) {
            printerClient.connect()
        }
    }

    private fun updatePreviewDimensions(preview: ImageView, size: LabelSize) {
        val availableWidthDp = resources.displayMetrics.run { (widthPixels / density).toInt() } - 48
        val proportionalHeightDp = availableWidthDp * size.heightMm / size.widthMm
        preview.layoutParams = (preview.layoutParams as LinearLayout.LayoutParams).apply {
            height = dp(proportionalHeightDp.coerceIn(120, 300))
        }
    }

    private fun bindLabelProduct(
        product: ProductLabelProduct,
        photo: ImageView,
        details: TextView,
        link: Button,
    ) {
        currentLabelProduct = product
        sessionPreferences.edit()
            .putString(LABEL_PRODUCT_KEY, product.toStateJson())
            .apply()
        details.text = buildString {
            append(product.name)
            append("\n\nPreço: ").append(product.formattedPrice)
            if (product.sku.isNotBlank()) append("\nSKU: ").append(product.sku)
            if (product.ean.isNotBlank()) append("\nEAN: ").append(product.ean)
            append("\nEstoque: ").append(product.stockQuantity).append(" un.")
            append("\n").append(product.publicUrl)
        }
        link.isEnabled = true
        loadProductImage(product.imageUrl, photo)
        refreshLabelPreview()
    }

    private fun refreshLabelPreview() {
        val product = currentLabelProduct ?: return
        labelPreview?.setImageBitmap(LabelRenderer.render(product, currentLabelSize))
    }

    private fun selectProductForLabel(
        rawQuery: String,
        status: TextView,
        onSelected: (ProductLabelProduct) -> Unit,
    ) {
        findProducts(rawQuery, status) { products ->
            val normalized = rawQuery.trim()
            val selected = products.firstOrNull {
                it.sku.equals(normalized, true) || it.ean.equals(normalized, true) || it.id.equals(normalized, true)
            } ?: products.firstOrNull()
            if (selected == null) status.text = "Nenhum produto encontrado."
            else {
                status.text = "Produto selecionado: ${selected.name}"
                onSelected(selected)
            }
        }
    }

    private fun searchProducts(rawQuery: String, result: TextView) {
        findProducts(rawQuery, result) { products ->
            result.text = if (products.isEmpty()) "Nenhum produto encontrado." else buildString {
                append("Produtos encontrados:\n")
                products.take(10).forEach { product ->
                    append("\n• ").append(product.name)
                    if (product.sku.isNotBlank()) append("\n  SKU: ").append(product.sku)
                    if (product.ean.isNotBlank()) append(" | EAN: ").append(product.ean)
                    append(" | ").append(product.formattedPrice)
                    append(" | Estoque: ").append(product.stockQuantity)
                    append('\n')
                }
            }
        }
    }

    private fun findProducts(rawQuery: String, result: TextView, onSuccess: (List<ProductLabelProduct>) -> Unit) {
        val value = rawQuery.trim()
        if (value.isBlank()) {
            result.text = "Informe ou leia um código."
            return
        }
        result.text = "Consultando estoque…"
        runAsync {
            val encoded = URLEncoder.encode(value, "UTF-8")
            val response = VpsApiClient(token.orEmpty()).get("/products?search=$encoded&compact=true&limit=10")
            runOnUiThread {
                response.fold(
                    onSuccess = { body ->
                        runCatching { ProductLabelProduct.parseList(body) }.fold(
                            onSuccess = onSuccess,
                            onFailure = {
                                result.text = try {
                                    JSONObject(body).optString("error", "Resposta inválida da API.")
                                } catch (_: Exception) {
                                    "Resposta inválida da API."
                                }
                            },
                        )
                    },
                    onFailure = { error ->
                        if (VpsApiClient.isUnauthorized(error)) {
                            token = null
                            sessionPreferences.edit().remove(SESSION_TOKEN_KEY).apply()
                            SalesCache.clearAll(applicationContext)
                            Toast.makeText(
                                this,
                                "Sua sessão expirou. Entre novamente.",
                                Toast.LENGTH_LONG,
                            ).show()
                            showLogin()
                        } else {
                            result.text = error.message ?: "Falha na consulta."
                        }
                    },
                )
            }
        }
    }

    private fun loadProductImage(imageUrl: String?, target: ImageView) {
        target.setImageDrawable(null)
        target.tag = imageUrl
        if (imageUrl.isNullOrBlank()) {
            target.contentDescription = "Produto sem foto"
            return
        }
        target.contentDescription = "Carregando foto do produto"
        runAsync {
            val bitmap = runCatching {
                val connection = URL(imageUrl).openConnection() as HttpURLConnection
                connection.connectTimeout = 12_000
                connection.readTimeout = 18_000
                connection.inputStream.use(BitmapFactory::decodeStream).also { connection.disconnect() }
            }.getOrNull()
            runOnUiThread {
                if (target.tag == imageUrl) {
                    if (bitmap != null) {
                        target.setImageBitmap(bitmap)
                        target.contentDescription = "Foto do produto"
                    } else {
                        target.contentDescription = "Não foi possível carregar a foto do produto"
                    }
                }
            }
        }
    }

    private fun ensureCameraPermission(status: TextView, action: () -> Unit) {
        if (hasCameraPermission()) action()
        else {
            pendingCameraAction = action
            status.text = "Autorize a câmera para ler o código."
            requestPermissions(arrayOf(Manifest.permission.CAMERA), REQUEST_CAMERA)
        }
    }

    private fun launchScanner(onValue: (String) -> Unit) {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(
            Barcode.FORMAT_QR_CODE,
            Barcode.FORMAT_EAN_13,
            Barcode.FORMAT_EAN_8,
            Barcode.FORMAT_CODE_128,
            Barcode.FORMAT_CODE_39,
            Barcode.FORMAT_UPC_A,
            Barcode.FORMAT_UPC_E,
            Barcode.FORMAT_ITF,
        ).build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { barcode -> barcode.rawValue?.takeIf { it.isNotBlank() }?.let(onValue) }
            .addOnFailureListener { error -> Toast.makeText(this, "Não foi possível abrir o leitor: ${error.message}", Toast.LENGTH_LONG).show() }
    }

    private fun requestBluetoothAndConnect() {
        if (!hasBluetoothPermission() && Build.VERSION.SDK_INT >= 31) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), REQUEST_BLUETOOTH)
        } else {
            printerClient.connect()
        }
    }

    private fun switchPrinterProfile(profile: PrinterProfile) {
        if (profile == activePrinterProfile) return
        printerClient.close()
        activePrinterProfile = profile
        sessionPreferences.edit()
            .putString(PRINTER_PROFILE_KEY, profile.preferenceValue)
            .apply()
        val client = printerClient
        currentPrinterMessage = when (client.state) {
            PrinterConnectionState.CONNECTED -> "${profile.shortName} conectada."
            PrinterConnectionState.PRINTING -> "Imprimindo na ${profile.shortName}…"
            else -> "${profile.shortName} desconectada."
        }
    }

    private fun hasCameraPermission(): Boolean =
        checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun hasSalesNotificationPermission(): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun requestSalesNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && !hasSalesNotificationPermission()) {
            requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_NOTIFICATIONS,
            )
        } else {
            PushRegistration.refresh(applicationContext)
        }
    }

    @SuppressLint("MissingPermission")
    private fun requestEnableBluetooth() {
        if (!hasBluetoothPermission()) return
        startActivity(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE))
    }

    private fun hasBluetoothPermission(): Boolean =
        Build.VERSION.SDK_INT < 31 || checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun permissionSummary(): String {
        val camera = if (hasCameraPermission()) "câmera autorizada" else "câmera pendente"
        val bluetooth = if (hasBluetoothPermission()) "Bluetooth autorizado" else "Bluetooth pendente"
        val notifications = if (hasSalesNotificationPermission()) {
            "notificações autorizadas"
        } else {
            "notificações pendentes"
        }
        return "$camera • $bluetooth • $notifications"
    }

    private fun permissionCard(title: String, granted: Boolean, description: String) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(14))
        surface(pal.surface)
        val tone = if (granted) MdvPalette.Tone.SUCCESS else MdvPalette.Tone.DANGER
        addView(iconBadge(if (granted) R.drawable.ic_check_circle else R.drawable.ic_alert_circle_outline, tone, 40).apply {
            (layoutParams as LinearLayout.LayoutParams).marginEnd = dp(14)
        })
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(text(title, 17, pal.text).apply { setPadding(0, 0, 0, dp(2)) })
                addView(text(description, 14, pal.muted).apply { setPadding(0, 0, 0, dp(6)) })
                addView(chipRow(chip(if (granted) "✓ Autorizada" else "! Pendente", tone)).apply {
                    (layoutParams as LinearLayout.LayoutParams).bottomMargin = 0
                })
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(12)
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_SIGNED_WARRANTY_PHOTO) {
            val photo = pendingWarrantyPhotoFile
            val sale = pendingWarrantySale
            if (resultCode == RESULT_OK && photo != null && sale != null && photo.length() > 0) {
                uploadSignedWarrantyPhoto(sale, photo)
            } else {
                photo?.delete()
                pendingWarrantyPhotoFile = null
                pendingWarrantySale = null
                sale?.let(::showSaleDetails)
            }
            return
        }
        if (requestCode == REQUEST_PC_READER_PHOTO) {
            val photo = pendingPcReaderPhoto
            pendingPcReaderPhoto = null
            if (resultCode == RESULT_OK && photo != null && photo.length() > 0) {
                readPcReaderImage { decodeScaled({ photo.inputStream() }).also { photo.delete() } }
            } else { photo?.delete(); showPcReader() }
            return
        }
        if (requestCode == REQUEST_PC_READER_GALLERY) {
            val uri = data?.data
            if (resultCode == RESULT_OK && uri != null) readPcReaderImage { decodeScaled({ contentResolver.openInputStream(uri) }) } else showPcReader()
            return
        }
        if (resultCode != RESULT_OK) return
        when (requestCode) {
            REQUEST_SALES_SYSTEM_SOUND -> {
                val uri = data?.getParcelableExtra<Uri>(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
                SalesSoundSettings.useSystemSound(applicationContext, uri)
                showSalesSoundSettings()
                Toast.makeText(this, "Toque do sistema selecionado.", Toast.LENGTH_SHORT).show()
            }
            REQUEST_SALES_CUSTOM_SOUND -> {
                val uri = data?.data ?: return
                val displayName = contentDisplayName(uri)
                runAsync {
                    val result = runCatching {
                        SalesSoundSettings.importCustomSound(applicationContext, uri, displayName)
                    }
                    runOnUiThread {
                        result.fold(
                            onSuccess = {
                                showSalesSoundSettings()
                                Toast.makeText(this, "Áudio importado.", Toast.LENGTH_SHORT).show()
                            },
                            onFailure = {
                                Toast.makeText(
                                    this,
                                    it.message ?: "Não foi possível importar o áudio.",
                                    Toast.LENGTH_LONG,
                                ).show()
                            },
                        )
                    }
                }
            }
        }
    }

    private fun contentDisplayName(uri: Uri): String =
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        } ?: "Áudio personalizado"

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
        when (requestCode) {
            REQUEST_CAMERA -> {
                val action = pendingCameraAction
                pendingCameraAction = null
                if (granted) action?.invoke()
                else Toast.makeText(this, "A câmera continua bloqueada. Você pode autorizá-la em Permissões do celular.", Toast.LENGTH_LONG).show()
            }
            REQUEST_BLUETOOTH -> {
                if (granted) printerClient.connect()
                else onPrinterState(
                    activePrinterProfile,
                    PrinterConnectionState.ERROR,
                    "Permissão Bluetooth não autorizada.",
                )
            }
            REQUEST_NOTIFICATIONS -> {
                if (granted) {
                    PushRegistration.refresh(applicationContext)
                    Toast.makeText(
                        this,
                        "Notificações de vendas ativadas.",
                        Toast.LENGTH_SHORT,
                    ).show()
                } else {
                    Toast.makeText(
                        this,
                        "Sem essa permissão, novas vendas não aparecerão como aviso.",
                        Toast.LENGTH_LONG,
                    ).show()
                }
            }
        }
    }

    private fun openAppSettings() {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    }

    private fun openUrl(url: String) {
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            .onFailure { Toast.makeText(this, "Não foi possível abrir o link.", Toast.LENGTH_LONG).show() }
    }

    private fun filterStockLocations(
        locations: List<StockLocationBox>,
        rawQuery: String,
        filterIndex: Int,
    ): List<StockLocationBox> {
        val query = normalizeSearchText(rawQuery)
        return locations
            .asSequence()
            .filter { location ->
                val number = location.boxNumber
                when (filterIndex) {
                    1 -> number != null && number in 1..20
                    2 -> number != null && number in 21..40
                    3 -> number != null && number in 41..60
                    4 -> number != null && number in 61..80
                    5 -> number != null && number >= 81
                    6 -> number == null
                    else -> true
                }
            }
            .filter { location ->
                query.isBlank() || normalizeSearchText(
                    listOfNotNull(
                        location.displayName,
                        location.code,
                        location.description,
                    ).joinToString(" "),
                ).contains(query)
            }
            .sortedWith(
                compareBy<StockLocationBox>(
                    { it.boxNumber ?: Int.MAX_VALUE },
                    { normalizeSearchText(it.displayName) },
                ),
            )
            .toList()
    }

    private fun normalizeSearchText(value: String): String =
        Normalizer.normalize(value.trim(), Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "")
            .lowercase()

    private fun field(hint: String, secret: Boolean = false) = EditText(this).apply {
        this.hint = hint
        textSize = 16f
        if (secret) inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(12)
        }
    }

    private fun text(value: String, size: Int, color: Int) = TextView(this).apply {
        text = value
        textSize = size.toFloat()
        setTextColor(color)
        typeface = when {
            size >= 24 -> Typeface.create("sans-serif", Typeface.BOLD)
            size >= 17 -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
            else -> Typeface.create("sans-serif", Typeface.NORMAL)
        }
        if (size >= 24) letterSpacing = -0.01f
        setLineSpacing(0f, 1.12f)
        setPadding(0, 0, 0, if (size >= 24) dp(6) else dp(10))
    }

    /** Botão tonal (verde claro), o padrão do tema. */
    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        setOnClickListener { action() }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(10)
        }
    }

    /** Ação principal da tela: botão cheio, grande. */
    private fun primaryButton(label: String, action: () -> Unit) = button(label, action).apply {
        setBackgroundResource(R.drawable.bg_button_primary)
        setTextColor(
            ColorStateList(
                arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()),
                intArrayOf(pal.subtle, pal.onPrimary),
            ),
        )
        textSize = 16f
        minimumHeight = dp(56)
        minHeight = dp(56)
    }

    /** Botão discreto (contorno), para ações secundárias como Sair. */
    private fun outlinedButton(label: String, action: () -> Unit) = button(label, action).apply {
        background = MdvShapes.clickable(
            MdvShapes.rounded(pal.surface, dp(14).toFloat(), dp(1), pal.outline),
            pal.ripple,
            dp(14).toFloat(),
        )
        setTextColor(pal.muted)
    }

    /** Barra do topo: botão voltar redondo + nome da tela em texto pequeno. */
    private fun back(label: String, action: () -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        contentDescription = "Voltar: $label"
        isClickable = true
        isFocusable = true
        setOnClickListener { action() }
        background = MdvShapes.clickable(MdvShapes.pill(0, dp(44).toFloat()), pal.ripple, dp(22).toFloat())
        setPadding(0, 0, dp(14), 0)
        addView(
            ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.ic_arrow_left)
                imageTintList = ColorStateList.valueOf(pal.text)
                background = MdvShapes.pill(pal.surface, dp(44).toFloat())
                elevation = if (pal.isDark) 0f else dp(1).toFloat()
                setPadding(dp(10), dp(10), dp(10), dp(10))
            },
            LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(10) },
        )
        addView(
            TextView(this@MainActivity).apply {
                text = "Voltar"
                textSize = 14f
                setTextColor(pal.muted)
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
            },
        )
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(14) }
    }

    /** Fundo de card: cantos arredondados, elevação leve no claro e contorno no escuro. */
    private fun View.surface(color: Int, radius: Int = 16) {
        val elevated = color == pal.surface
        background = MdvShapes.rounded(
            color,
            dp(radius).toFloat(),
            if (elevated && pal.isDark) dp(1) else 0,
            pal.outline,
        )
        elevation = if (elevated && !pal.isDark) dp(1).toFloat() else 0f
        if (isClickable) {
            background = MdvShapes.clickable(background, pal.ripple, dp(radius).toFloat())
        }
    }

    private fun View.clickableSurface(color: Int, radius: Int = 16, action: () -> Unit) {
        isClickable = true
        isFocusable = true
        setOnClickListener { action() }
        surface(color, radius)
    }

    /** Selo/chip de status colorido. */
    private fun chip(label: String, tone: MdvPalette.Tone) = TextView(this).apply {
        text = label
        textSize = 12f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(pal.accent(tone))
        background = MdvShapes.pill(pal.container(tone), dp(26).toFloat())
        setPadding(dp(10), dp(4), dp(10), dp(4))
        maxLines = 1
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { marginEnd = dp(6) }
    }

    private fun chipRow(vararg chips: View) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        chips.forEach(::addView)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(8) }
    }

    /** Ícone num quadrado arredondado colorido. */
    private fun iconBadge(iconRes: Int, tone: MdvPalette.Tone, sizeDp: Int = 44) = ImageView(this).apply {
        setImageResource(iconRes)
        imageTintList = ColorStateList.valueOf(pal.accent(tone))
        background = MdvShapes.rounded(pal.container(tone), dp(sizeDp * 3 / 10).toFloat())
        val pad = dp(sizeDp / 4)
        setPadding(pad, pad, pad, pad)
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
    }

    /** Título de seção fora dos cards (ex.: "Estoque"). */
    private fun sectionTitle(title: String) = TextView(this).apply {
        text = title.uppercase(Locale.forLanguageTag("pt-BR"))
        textSize = 12f
        letterSpacing = 0.08f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(pal.subtle)
        setPadding(dp(4), dp(10), 0, dp(8))
    }

    /** Bloco de formulário/detalhe: card com título de seção. Os filhos entram com addView. */
    private fun sectionCard(title: String? = null, subtitle: String? = null, tone: MdvPalette.Tone? = null) =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(8))
            surface(tone?.let(pal::container) ?: pal.surface)
            if (title != null) {
                addView(text(title, 18, tone?.let(pal::accent) ?: pal.text).apply { setPadding(0, 0, 0, dp(4)) })
            }
            if (subtitle != null) addView(text(subtitle, 14, pal.muted))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(14) }
        }

    /** Cabeçalho de tela: título grande + uma linha curta. */
    private fun header(title: String, subtitle: String? = null, color: Int = pal.text): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(text(title, 28, color))
            if (subtitle != null) addView(text(subtitle, 15, pal.muted))
            setPadding(dp(2), 0, 0, dp(6))
        }

    /** Item de lista em card: título forte, detalhe e seta à direita. */
    private fun card(
        heading: String,
        detail: String,
        iconRes: Int? = null,
        tone: MdvPalette.Tone = MdvPalette.Tone.PRIMARY,
        action: () -> Unit,
    ) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(16), dp(14), dp(12), dp(14))
        minimumHeight = dp(64)
        clickableSurface(pal.surface) { action() }
        if (iconRes != null) {
            addView(iconBadge(iconRes, tone, 40).apply {
                (layoutParams as LinearLayout.LayoutParams).marginEnd = dp(14)
            })
        }
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(text(heading, 17, pal.text).apply { setPadding(0, 0, 0, dp(2)) })
                if (detail.isNotBlank()) addView(text(detail, 14, pal.muted).apply { setPadding(0, 0, 0, 0) })
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        addView(
            ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.ic_chevron_right)
                imageTintList = ColorStateList.valueOf(pal.subtle)
            },
            LinearLayout.LayoutParams(dp(24), dp(24)).apply { marginStart = dp(8) },
        )
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(12)
        }
    }

    /** Card da tela inicial: ícone, título, 1 linha e selo opcional. */
    private fun dashboardTile(
        iconRes: Int,
        title: String,
        detail: String,
        tone: MdvPalette.Tone,
        badge: String? = null,
        badgeTone: MdvPalette.Tone = tone,
        action: () -> Unit,
    ) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(14), dp(14), dp(14))
        minimumHeight = dp(142)
        contentDescription = "$title. $detail"
        clickableSurface(pal.surface, 18) { action() }
        addView(
            LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(iconBadge(iconRes, tone, 44))
                addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 1, 1f))
                if (badge != null) addView(chip(badge, badgeTone).apply {
                    (layoutParams as LinearLayout.LayoutParams).marginEnd = 0
                })
            },
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(12)
            },
        )
        addView(text(title, 16, pal.text).apply {
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            setPadding(0, 0, 0, dp(2))
            maxLines = 2
        })
        addView(text(detail, 13, pal.muted).apply {
            setPadding(0, 0, 0, 0)
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
        })
    }

    /** Grade de 2 colunas para os cards da tela inicial. */
    private fun tileGrid(tiles: List<View>) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        tiles.chunked(2).forEach { pair ->
            addView(
                LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    pair.forEachIndexed { index, tile ->
                        addView(tile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f).apply {
                            if (index == 0) marginEnd = dp(6) else marginStart = dp(6)
                        })
                    }
                    if (pair.size == 1) {
                        addView(View(this@MainActivity), LinearLayout.LayoutParams(0, 1, 1f).apply { marginStart = dp(6) })
                    }
                },
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(12)
                },
            )
        }
    }

    private fun runAsync(work: () -> Unit) = Thread(work).start()

    private fun handleProtectedApiFailure(
        error: Throwable,
        status: TextView,
        fallbackMessage: String,
    ) {
        if (!VpsApiClient.isUnauthorized(error)) {
            status.text = error.message ?: fallbackMessage
            return
        }

        status.text = "Confirmando sua sessão…"
        val accessToken = token.orEmpty()
        runAsync {
            val sessionResult = VpsApiClient(accessToken).get("/auth/me")
            runOnUiThread {
                if (sessionResult.isSuccess) {
                    status.text = "Sua sessão continua ativa, mas o acesso aos locais foi recusado. Tente novamente."
                    return@runOnUiThread
                }

                val sessionError = sessionResult.exceptionOrNull()
                if (sessionError != null && VpsApiClient.isUnauthorized(sessionError)) {
                    token = null
                    sessionPreferences.edit().remove(SESSION_TOKEN_KEY).apply()
                    SalesCache.clearAll(applicationContext)
                    Toast.makeText(
                        this,
                        "Sua sessão expirou. Entre novamente.",
                        Toast.LENGTH_LONG,
                    ).show()
                    showLogin()
                } else {
                    status.text = sessionError?.message ?: fallbackMessage
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun systemBarTop(insets: WindowInsets): Int =
        if (Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars()).top
        else insets.systemWindowInsetTop

    @Suppress("DEPRECATION")
    private fun systemBarBottom(insets: WindowInsets): Int =
        if (Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars()).bottom
        else insets.systemWindowInsetBottom

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private val pal by lazy { MdvPalette(this) }

    private fun appVersionText() = text(
        "Versão ${BuildConfig.VERSION_NAME}",
        13,
        pal.subtle,
    ).apply {
        gravity = Gravity.CENTER_HORIZONTAL
    }

    private val sessionPreferences by lazy {
        getSharedPreferences(SESSION_PREFERENCES, MODE_PRIVATE)
    }

    companion object {
        private const val REQUEST_BLUETOOTH = 41
        private const val REQUEST_CAMERA = 42
        private const val REQUEST_NOTIFICATIONS = 43
        private const val REQUEST_SALES_SYSTEM_SOUND = 44
        private const val REQUEST_SALES_CUSTOM_SOUND = 45
        private const val REQUEST_SIGNED_WARRANTY_PHOTO = 46
        private const val REQUEST_PC_READER_PHOTO = 47
        private const val REQUEST_PC_READER_GALLERY = 48
        private const val SESSION_PREFERENCES = "mdv_admin_session"
        private const val SESSION_TOKEN_KEY = "access_token"
        private const val LABEL_PRODUCT_KEY = "selected_label_product"
        private const val PRINTER_PROFILE_KEY = "printer_profile"
        private const val GENERIC_PRINTER_ADDRESS_KEY = "generic_printer_address"
        private const val SHOPEE_BUYER_RATING_TEMPLATE_KEY = "shopee_buyer_rating_template"
        private const val STATE_LABEL_PRODUCT = "state_label_product"
        private const val STATE_SCREEN = "state_screen"
        private const val STATE_STOCK_LOCATION_ID = "state_stock_location_id"
        private const val STATE_STOCK_LOCATION_NAME = "state_stock_location_name"
        private const val STATE_TRANSFER_LINES = "state_transfer_lines"
        private const val STATE_TRANSFER_TARGET_ID = "state_transfer_target_id"
        private const val STATE_SALES_CHANNEL = "state_sales_channel"
        private const val STATE_SALE_ID = "state_sale_id"
        private const val STATE_SALES_FILTER = "state_sales_filter"
        private const val STATE_CUSTOM_LABEL_TEXT = "state_custom_label_text"
        private const val STATE_CUSTOM_LABEL_FONT_PERCENT = "state_custom_label_font_percent"
        private const val STATE_SHOPEE_CONVERSATION_ID = "state_shopee_conversation_id"
        private const val STATE_SHOPEE_BUYER_ID = "state_shopee_buyer_id"
        private const val STATE_SHOPEE_BUYER_NAME = "state_shopee_buyer_name"
        private const val SCREEN_LOGIN = "login"
        private const val SCREEN_DASHBOARD = "dashboard"
        private const val SCREEN_PERMISSIONS = "permissions"
        private const val SCREEN_STOCK = "stock"
        private const val SCREEN_STOCK_CONTENTS = "stock_contents"
        private const val SCREEN_STOCK_BATCH_BUILD = "stock_batch_build"
        private const val SCREEN_STOCK_TRANSFER = "stock_transfer"
        private const val SCREEN_STOCK_DISTRIBUTE = "stock_distribute" // repartir-locais-v1
        private const val SCREEN_LABELS = "labels"
        private const val SCREEN_CUSTOM_LABEL = "custom_label"
        private const val SCREEN_SALES = "sales"
        private const val SCREEN_SALES_SOUND = "sales_sound"
        private const val SCREEN_SALES_LIST = "sales_list"
        private const val SCREEN_SALES_DETAIL = "sales_detail"
        private const val SCREEN_SHOPEE_SUPPORT = "shopee_support"
        private const val SCREEN_SHOPEE_REVIEWS = "shopee_reviews"
        private const val SCREEN_SHOPEE_CONVERSATIONS = "shopee_conversations"
        private const val SCREEN_SHOPEE_CONVERSATION = "shopee_conversation"
        private const val SCREEN_MARKETING = "marketing"
        private const val SCREEN_LOCATION_TRANSFER = "location_transfer"
        private const val SCREEN_RETURNS = "returns"
        private const val SCREEN_PC_READER = "pc_reader"
        private const val SCREEN_RETURN_ORDER = "return_order"
        private const val STATE_RETURN_QUERY = "state_return_query"
        private const val STATE_MOVE_ORIGIN = "state_move_origin"
        private const val STATE_MOVE_DESTINATION = "state_move_destination"
        private const val STATE_MOVE_LINES = "state_move_lines"
        private const val LOCATION_TRANSFER_HISTORY_KEY = "location_transfer_history"
        private const val SHOPEE_COMPLETED_ORDERS_URL =
            "https://seller.shopee.com.br/portal/sale/order?type=completed"
        private const val DEFAULT_SHOPEE_BUYER_RATING_TEMPLATE =
            "Excelente comprador! Pagamento rápido e negociação tranquila. Agradecemos pela compra!"
        private val MARKETING_CURRENCY = NumberFormat.getCurrencyInstance(Locale.forLanguageTag("pt-BR"))
        private val MARKETING_INTEGER = NumberFormat.getIntegerInstance(Locale.forLanguageTag("pt-BR"))
        private val MARKETING_DECIMAL = NumberFormat.getNumberInstance(Locale.forLanguageTag("pt-BR")).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }
        private val MARKETING_PERIODS = listOf(
            "last_7d" to "Últimos 7 dias",
            "last_14d" to "Últimos 14 dias",
            "last_30d" to "Últimos 30 dias",
            "this_month" to "Este mês",
        )
        private val MARKETING_METRIC_SECTIONS = listOf(
            MarketingMetricSection(
                "Resultados de negócio",
                "Indicadores mais próximos das vendas e do atendimento no WhatsApp.",
                listOf(
                    MarketingMetricDefinition("conversations", "Conversas iniciadas", MarketingMetricFormat.INTEGER, "Conversas atribuídas pela Meta aos anúncios.", "Confira no bot se as conversas são qualificadas.", true),
                    MarketingMetricDefinition("costPerConversation", "Custo por conversa", MarketingMetricFormat.CURRENCY, "Gasto dividido pelas conversas atribuídas.", "Analise junto da qualidade e da taxa de fechamento.", true),
                    MarketingMetricDefinition("purchases", "Compras atribuídas", MarketingMetricFormat.INTEGER, "Compras que a Meta conseguiu atribuir à campanha.", "Zero também pode indicar que a mensuração ainda não foi configurada.", true),
                    MarketingMetricDefinition("purchaseValue", "Receita atribuída", MarketingMetricFormat.CURRENCY, "Valor das compras atribuído aos anúncios.", "Depende do envio correto de valores pelo Pixel, CAPI ou atendimento.", true),
                    MarketingMetricDefinition("costPerPurchase", "Custo por compra", MarketingMetricFormat.CURRENCY, "Gasto dividido pelas compras atribuídas.", "Compare com margem, lucro e ticket médio.", true),
                    MarketingMetricDefinition("roas", "ROAS", MarketingMetricFormat.RATIO, "Receita atribuída dividida pelo gasto.", "ROAS 3x significa R$ 3 atribuídos por R$ 1 investido; não é lucro.", true),
                ),
            ),
            MarketingMetricSection(
                "Investimento e entrega",
                "Quanto foi gasto e como os anúncios foram distribuídos.",
                listOf(
                    MarketingMetricDefinition("spend", "Gasto realizado", MarketingMetricFormat.CURRENCY, "Valor efetivamente consumido no período.", "Compare com o orçamento autorizado e os resultados."),
                    MarketingMetricDefinition("impressions", "Impressões", MarketingMetricFormat.INTEGER, "Total de exibições, incluindo repetições.", "Não representa pessoas únicas."),
                    MarketingMetricDefinition("reach", "Alcance", MarketingMetricFormat.INTEGER, "Estimativa de pessoas únicas alcançadas.", "Ajuda a avaliar cobertura em Petrolina e Juazeiro."),
                    MarketingMetricDefinition("frequency", "Frequência", MarketingMetricFormat.DECIMAL, "Média de exibições por pessoa alcançada.", "Alta com queda de resposta pode indicar saturação."),
                    MarketingMetricDefinition("cpm", "CPM", MarketingMetricFormat.CURRENCY, "Custo para mil impressões.", "Diagnostica o preço da entrega; CPM baixo não garante venda."),
                ),
            ),
            MarketingMetricSection(
                "Cliques e intenção",
                "Separa interações amplas das ações que aproximam o cliente do WhatsApp.",
                listOf(
                    MarketingMetricDefinition("clicks", "Todos os cliques", MarketingMetricFormat.INTEGER, "Qualquer clique no anúncio.", "Pode incluir ações sem intenção de compra."),
                    MarketingMetricDefinition("uniqueClicks", "Cliques únicos", MarketingMetricFormat.INTEGER, "Pessoas diferentes que clicaram.", "Reduz o efeito de cliques repetidos."),
                    MarketingMetricDefinition("linkClicks", "Cliques no link/CTA", MarketingMetricFormat.INTEGER, "Cliques no destino ou chamada principal.", "Deve aproximar o cliente do WhatsApp."),
                    MarketingMetricDefinition("outboundClicks", "Cliques de saída", MarketingMetricFormat.INTEGER, "Cliques que saíram das superfícies da Meta.", "Ajuda a confirmar avanço ao destino."),
                    MarketingMetricDefinition("ctr", "CTR", MarketingMetricFormat.PERCENT, "Percentual de impressões que gerou clique.", "Mede capacidade de gerar ação, não qualidade da conversa."),
                    MarketingMetricDefinition("cpc", "CPC", MarketingMetricFormat.CURRENCY, "Gasto dividido por todos os cliques.", "É diagnóstico; venda e conversa qualificada continuam prioritárias."),
                    MarketingMetricDefinition("costPerLinkClick", "Custo por clique no CTA", MarketingMetricFormat.CURRENCY, "Gasto dividido pelos cliques no link principal.", "É mais específico para o caminho até o WhatsApp."),
                ),
            ),
            MarketingMetricSection(
                "Interação e vídeo",
                "Sinais auxiliares do criativo, sem confundir engajamento com venda.",
                listOf(
                    MarketingMetricDefinition("engagements", "Interações com o anúncio", MarketingMetricFormat.INTEGER, "Interações registradas pela Meta.", "Ajuda a entender atenção, mas não comprova compra."),
                    MarketingMetricDefinition("videoPlays", "Reproduções de vídeo", MarketingMetricFormat.INTEGER, "Reproduções dos criativos em vídeo.", "Use apenas quando o anúncio tiver vídeo.", true),
                    MarketingMetricDefinition("thruPlays", "ThruPlays", MarketingMetricFormat.INTEGER, "Visualizações qualificadas pelo critério da Meta.", "Ajuda a avaliar retenção; não é resultado de venda.", true),
                ),
            ),
        )
        private val STOCK_LOCATION_FILTER_LABELS = listOf(
            "Todas as caixas",
            "Caixas 1 a 20",
            "Caixas 21 a 40",
            "Caixas 41 a 60",
            "Caixas 61 a 80",
            "Caixas 81 ou mais",
            "Outros locais",
        )
    }
}
