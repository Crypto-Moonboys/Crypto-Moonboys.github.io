idf_component_register(
    SRCS "main.cpp" "hardware.cpp" "network.cpp"
    INCLUDE_DIRS "." "../../include"
    PRIV_REQUIRES
        waveshare_boards gen_bmgr_codes esp_lcd esp_lvgl_adapter lvgl__lvgl esp_codec_dev
        espressif__cjson esp_http_client esp_http_server esp_event esp_netif esp_wifi
        esp_timer esp_hw_support heap lwip mbedtls nvs_flash
)
target_compile_features(${COMPONENT_LIB} PRIVATE cxx_std_17)
