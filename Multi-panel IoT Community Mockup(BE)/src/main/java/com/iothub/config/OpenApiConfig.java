package com.iothub.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.core.jackson.ModelResolver;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.BooleanSchema;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.ObjectSchema;
import io.swagger.v3.oas.models.media.StringSchema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.responses.ApiResponses;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import io.swagger.v3.oas.models.tags.Tag;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;
import java.util.Map;

/**
 * Tài liệu OpenAPI / Swagger UI tại /swagger-ui.html.
 * Cách dùng: gọi POST /api/auth/login → copy "token" → bấm Authorize → dán token → Try it out.
 */
@Configuration
public class OpenApiConfig {

    public static final String TAG_AUTH = "1. Xác thực";
    public static final String TAG_USER = "2. Người dùng";
    public static final String TAG_SENSOR = "3. Cảm biến";
    public static final String TAG_DEVICE = "4. Thiết bị LED";
    public static final String TAG_SCHEDULE = "5. Lịch trình";
    public static final String TAG_SYSTEM = "6. Hệ thống và realtime";

    private static final String SECURITY = "bearer";

    private static final String DESCRIPTION = """
            RESTful API của hệ thống **IoT Community Hub** (NodeMCU ESP8266 + MQTT + Spring Boot + MySQL), \
            bám theo SRS Phụ lục B.

            ### Cách thử API
            1. Mở nhóm **1. Xác thực** → `POST /api/auth/login` → **Try it out** → **Execute** \
            (tài khoản mặc định `admin` / `admin123`).
            2. Copy giá trị `token` trong response.
            3. Bấm nút **Authorize** ở góc phải, dán token (không cần gõ chữ `Bearer`) → **Authorize**.
            4. Thử các API còn lại. Token được giữ lại khi tải lại trang.

            ### Quy ước
            - JSON dùng tên trường **snake_case**; thời gian theo ISO-8601 UTC.
            - Lỗi luôn có dạng `{ "success": false, "message": "..." }`.
            - API danh sách nhận `page` (mặc định 1), `limit` (mặc định 25, tối đa 500), trả kèm `total`, `total_pages`.
            - API có ổ khoá cần JWT; API quản trị cần vai trò **admin**.

            ### MQTT (không gọi qua HTTP)
            | Topic | Chiều | Nội dung |
            |---|---|---|
            | `sensor_data` | ESP8266 → Backend | `{device_mac, readings[{sensor_code, value, unit?}], timestamp}` mỗi 2 giây |
            | `device_control` | Backend → ESP8266 | `{action_id, device_code, action, brightness, interval_ms?}` |
            | `device_response` | ESP8266 → Backend | `{action_id, device_code, status, current_state, brightness, mode, message?}` |
            """;

    @Bean
    public OpenAPI iotHubOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        .title("IoT Community Hub API")
                        .version("1.0.0")
                        .description(DESCRIPTION)
                        .contact(new Contact().name("Phạm Minh Đức - B23DCCN185").url("https://github.com/duckkthoi/IOT")))
                .servers(List.of(new Server().url("/").description("Máy chủ hiện tại")))
                .tags(List.of(
                        new Tag().name(TAG_AUTH).description("Đăng ký, đăng nhập JWT, làm mới token, quên mật khẩu, OAuth (SRS B.2)"),
                        new Tag().name(TAG_USER).description("Hồ sơ cá nhân; quản lý tài khoản cho admin"),
                        new Tag().name(TAG_SENSOR).description("Dữ liệu cảm biến realtime, biểu đồ, tra cứu, xuất CSV, ngưỡng cảnh báo (SRS B.3)"),
                        new Tag().name(TAG_DEVICE).description("Danh sách LED, điều khiển qua MQTT có xác nhận, lịch sử điều khiển (SRS B.4)"),
                        new Tag().name(TAG_SCHEDULE).description("Lịch trình bật/tắt LED theo biểu thức cron (tác nhân Bộ lập lịch)"),
                        new Tag().name(TAG_SYSTEM).description("Thống kê, kiểm tra sức khoẻ, kênh Server-Sent Events")))
                .components(new Components()
                        .addSecuritySchemes(SECURITY, new SecurityScheme()
                                .type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")
                                .description("Dán access token lấy từ POST /api/auth/login"))
                        .addSchemas("ErrorResponse", new ObjectSchema()
                                .addProperty("success", new BooleanSchema().example(false))
                                .addProperty("message", new StringSchema().example("Mô tả lỗi"))))
                .addSecurityItem(new SecurityRequirement().addList(SECURITY));
    }

    /** Dùng ObjectMapper của ứng dụng (snake_case) để schema trong Swagger khớp JSON thật. */
    @Bean
    public ModelResolver modelResolver(ObjectMapper objectMapper) {
        return new ModelResolver(objectMapper);
    }

    /** Tự thêm phản hồi lỗi chung: 401/403 cho API cần token, 500 cho mọi API. */
    @Bean
    public OpenApiCustomizer commonErrorResponses() {
        return openApi -> openApi.getPaths().values().forEach(path -> path.readOperations().forEach(op -> {
            ApiResponses responses = op.getResponses();
            boolean secured = op.getSecurity() == null || !op.getSecurity().isEmpty();
            if (secured) {
                responses.putIfAbsent("401", error("Chưa đăng nhập hoặc token không hợp lệ/hết hạn"));
                responses.putIfAbsent("403", error("Bạn không có quyền thực hiện thao tác này"));
            }
            responses.putIfAbsent("500", error("Lỗi hệ thống phía Backend"));
        }));
    }

    private static ApiResponse error(String message) {
        MediaType json = new MediaType()
                .schema(new ObjectSchema().$ref("#/components/schemas/ErrorResponse"))
                .example(Map.of("success", false, "message", message));
        return new ApiResponse().description(message).content(new Content().addMediaType("application/json", json));
    }
}
