package com.iothub.sensor;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import io.swagger.v3.oas.annotations.tags.Tag;
import com.iothub.config.OpenApiConfig;

import com.iothub.common.ActiveStatus;
import com.iothub.common.ApiException;
import com.iothub.common.CsvWriter;
import com.iothub.common.PageRequest;
import com.iothub.common.PageResponse;
import com.iothub.common.TimeRange;
import com.iothub.config.AppProperties;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Nhom API Cam bien - SRS B.3 (UC1, UC2, UC4). */
@Tag(name = OpenApiConfig.TAG_SENSOR)
@RestController
@RequestMapping("/api/sensors")
public class SensorController {

    private final SensorQueryService query;
    private final SensorRepository sensors;
    private final AppProperties props;

    public SensorController(SensorQueryService query, SensorRepository sensors, AppProperties props) {
        this.query = query;
        this.sensors = sensors;
        this.props = props;
    }

    /** B.3.1 - gia tri moi nhat. ?trend=16 de kem chuoi xu huong ngan han cho tung the. */
    @Operation(summary = "Giá trị mới nhất của từng cảm biến", description = "SRS B.3.1. online/signal cho biết cảm biến còn gửi dữ liệu (quá 30 giây là mất tín hiệu). trend = N trả kèm N điểm xu hướng.")
    @GetMapping("/realtime")
    public Map<String, Object> realtime(@RequestParam(defaultValue = "0") int trend) {
        return Map.of("success", true, "data", query.realtime(trend));
    }

    /** Mo rong: N diem gan nhat cho bieu do LIVE (moi diem gom ca 3 cam bien). */
    @Operation(summary = "Chuỗi điểm cho biểu đồ LIVE", description = "N thời điểm gần nhất, mỗi điểm đủ nhiệt độ (°C), ánh sáng (lux), độ ẩm (%).")
    @ApiResponse(responseCode = "200", description = "OK", content = @Content(mediaType = "application/json",
            examples = @ExampleObject(value = "{\"success\":true,\"series\":[{\"time\":\"14:25:52\",\"temperature\":23.7,\"light\":69.8,\"humidity\":47.2,\"recorded_at\":\"2026-11-11T07:25:52Z\"}]}")))
    @GetMapping("/live")
    public Map<String, Object> live(@RequestParam(defaultValue = "16") int points) {
        return Map.of("success", true, "series", query.live(points));
    }

    /** B.3.2 - range: today | week | month; type: all | temperature | humidity | light. */
    @Operation(summary = "Dữ liệu biểu đồ theo ngày / tuần / tháng", description = "SRS B.3.2. range = today (trung bình theo giờ) | week | month (theo ngày); type = all | temperature | humidity | light.")
    @GetMapping("/history")
    public Map<String, Object> history(@RequestParam(defaultValue = "today") String range,
                                       @RequestParam(defaultValue = "all") String type) {
        return query.history(range, type);
    }

    /** B.3.3 - bang du lieu (moi dong mot lan do gom 3 cam bien), loc thoi gian + trang thai. */
    @Operation(summary = "Bảng dữ liệu gộp theo lần gửi", description = "SRS B.3.3. Mỗi dòng là một lần gửi gồm nhiệt độ, ánh sáng, độ ẩm và trạng thái. status = all | normal | warning. Tham số chung: page (mặc định 1), limit (mặc định 25, tối đa 500), time_range = all | 1h | 3h | 6h | 24h | today | custom (custom dùng from, to dạng ISO-8601).")
    @GetMapping("/data")
    public PageResponse<Map<String, Object>> data(@RequestParam(required = false) Integer page,
                                                  @RequestParam(required = false) Integer limit,
                                                  @RequestParam(required = false) String search,
                                                  @RequestParam(defaultValue = "all") String status,
                                                  @RequestParam(name = "time_range", defaultValue = "all") String timeRange,
                                                  @RequestParam(required = false) String from,
                                                  @RequestParam(required = false) String to,
                                                  @RequestParam(defaultValue = "newest") String sort) {
        return query.groupedData(filter(search, null, status, timeRange, from, to, null, sort), PageRequest.of(page, limit));
    }

    /** B.3.4 - cung tham so voi /data, tra file CSV. */
    @Operation(summary = "Xuất CSV bảng dữ liệu gộp", description = "SRS B.3.4. Cùng tham số với /api/sensors/data; trả file text/csv UTF-8 có BOM.")
    @GetMapping("/data/export")
    public void exportData(@RequestParam(required = false) String search,
                           @RequestParam(defaultValue = "all") String status,
                           @RequestParam(name = "time_range", defaultValue = "all") String timeRange,
                           @RequestParam(required = false) String from,
                           @RequestParam(required = false) String to,
                           @RequestParam(defaultValue = "newest") String sort,
                           HttpServletResponse response) {
        var f = filter(search, null, status, timeRange, from, to, null, sort);
        try (CsvWriter csv = CsvWriter.open(response, "du_lieu_cam_bien", props.zone())) {
            query.exportGrouped(f, csv);
        }
    }

    /**
     * Mo rong cho trang "Du lieu cam bien" hien tai cua Frontend: moi dong la MOT lan do cua MOT cam bien.
     * type: all | temperature | humidity | light; search_by: auto | id | value | time;
     * sort: newest | oldest | value_desc | value_asc | id_asc | id_desc | type_asc | type_desc.
     */
    @Operation(summary = "Tra cứu từng lần đo", description = "Bảng của trang Dữ liệu cảm biến. type = all | temperature | humidity | light; search_by = auto | id | value | time (auto: #ID → mã, số → giá trị, còn lại → thời gian); sort = newest | oldest | value_desc | value_asc | id_asc | id_desc | type_asc | type_desc. Tham số chung: page (mặc định 1), limit (mặc định 25, tối đa 500), time_range = all | 1h | 3h | 6h | 24h | today | custom (custom dùng from, to dạng ISO-8601).")
    @ApiResponse(responseCode = "200", description = "OK", content = @Content(mediaType = "application/json",
            examples = @ExampleObject(value = "{\"success\":true,\"total\":2241,\"page\":1,\"limit\":2,\"total_pages\":1121,\"data\":[{\"no\":2241,\"id\":\"#2241\",\"data_id\":2241,\"sensor_code\":\"LIGHT-01\",\"sensor_name\":\"Quang trở (LDR)\",\"sensor_type\":\"light\",\"value\":487,\"unit\":\"lux\",\"formatted_value\":\"487 lux\",\"status\":\"normal\",\"recorded_at\":\"2026-11-11T07:25:54Z\",\"timestamp\":\"2026-11-11 14:25:54\"}]}")))
    @GetMapping("/readings")
    public PageResponse<Map<String, Object>> readings(@RequestParam(required = false) Integer page,
                                                      @RequestParam(required = false) Integer limit,
                                                      @RequestParam(required = false) String search,
                                                      @RequestParam(name = "search_by", defaultValue = "auto") String searchBy,
                                                      @RequestParam(defaultValue = "all") String type,
                                                      @RequestParam(defaultValue = "all") String status,
                                                      @RequestParam(name = "time_range", defaultValue = "all") String timeRange,
                                                      @RequestParam(required = false) String from,
                                                      @RequestParam(required = false) String to,
                                                      @RequestParam(defaultValue = "newest") String sort) {
        return query.readings(filter(search, searchBy, status, timeRange, from, to, type, sort), PageRequest.of(page, limit));
    }

    @Operation(summary = "Xuất CSV từng lần đo", description = "Toàn bộ bản ghi khớp bộ lọc (không phân trang), đọc dạng stream.")
    @GetMapping("/readings/export")
    public void exportReadings(@RequestParam(required = false) String search,
                               @RequestParam(name = "search_by", defaultValue = "auto") String searchBy,
                               @RequestParam(defaultValue = "all") String type,
                               @RequestParam(defaultValue = "all") String status,
                               @RequestParam(name = "time_range", defaultValue = "all") String timeRange,
                               @RequestParam(required = false) String from,
                               @RequestParam(required = false) String to,
                               @RequestParam(defaultValue = "newest") String sort,
                               HttpServletResponse response) {
        var f = filter(search, searchBy, status, timeRange, from, to, type, sort);
        try (CsvWriter csv = CsvWriter.open(response, "sensor_readings", props.zone())) {
            query.exportReadings(f, csv);
        }
    }

    // ------------------------------------------------------------------ danh muc cam bien

    /** Danh muc cam bien kem nguong canh bao. */
    @Operation(summary = "Danh mục cảm biến và ngưỡng cảnh báo")
    @GetMapping
    public Map<String, Object> list() {
        List<Map<String, Object>> data = sensors.findAll(Sort.by("sensorId")).stream().map(SensorController::view).toList();
        return Map.of("success", true, "data", data);
    }

    public record UpdateSensorRequest(
            @Size(max = 100) String sensorName,
            @Size(max = 100) String location,
            @Size(max = 10) String unit,
            BigDecimal minThreshold,
            BigDecimal maxThreshold,
            ActiveStatus status,
            Boolean clearMinThreshold,
            Boolean clearMaxThreshold
    ) {}

    /** Admin chinh ten / vi tri / don vi / nguong canh bao. Nguong moi chi ap dung cho du lieu den sau. */
    @Operation(summary = "Sửa cảm biến / ngưỡng cảnh báo (admin)", description = "Ngưỡng mới áp dụng cho dữ liệu đến sau; clear_min_threshold / clear_max_threshold = true để bỏ ngưỡng.")
    @PutMapping("/{sensorId}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public Map<String, Object> update(@PathVariable Integer sensorId, @RequestBody @jakarta.validation.Valid UpdateSensorRequest req) {
        Sensor s = sensors.findById(sensorId).orElseThrow(() -> ApiException.notFound("Không tìm thấy cảm biến"));
        if (req.sensorName() != null && !req.sensorName().isBlank()) s.setSensorName(req.sensorName().trim());
        if (req.location() != null) s.setLocation(req.location().isBlank() ? null : req.location().trim());
        if (req.unit() != null && !req.unit().isBlank()) s.setUnit(req.unit().trim());
        if (req.minThreshold() != null) s.setMinThreshold(req.minThreshold());
        if (req.maxThreshold() != null) s.setMaxThreshold(req.maxThreshold());
        if (Boolean.TRUE.equals(req.clearMinThreshold())) s.setMinThreshold(null);
        if (Boolean.TRUE.equals(req.clearMaxThreshold())) s.setMaxThreshold(null);
        if (req.status() != null) s.setStatus(req.status());
        if (s.getMinThreshold() != null && s.getMaxThreshold() != null
                && s.getMinThreshold().compareTo(s.getMaxThreshold()) > 0) {
            throw ApiException.badRequest("min_threshold phải nhỏ hơn hoặc bằng max_threshold");
        }
        return Map.of("success", true, "data", view(sensors.save(s)));
    }

    private static Map<String, Object> view(Sensor s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sensor_id", s.getSensorId());
        m.put("sensor_code", s.getSensorCode());
        m.put("sensor_name", s.getSensorName());
        m.put("sensor_type", s.getSensorType().name());
        m.put("unit", s.getUnit());
        m.put("location", s.getLocation());
        m.put("min_threshold", SensorQueryService.num(s.getMinThreshold()));
        m.put("max_threshold", SensorQueryService.num(s.getMaxThreshold()));
        m.put("status", s.getStatus().name());
        m.put("created_at", s.getCreatedAt());
        return m;
    }

    private SensorQueryService.DataFilter filter(String search, String searchBy, String status, String timeRange,
                                                 String from, String to, String type, String sort) {
        String st = status == null ? "all" : status.trim().toLowerCase(Locale.ROOT);
        if (!List.of("all", "normal", "warning").contains(st)) {
            throw ApiException.badRequest("status phải là all | normal | warning");
        }
        SensorType sensorType = null;
        if (type != null && !"all".equalsIgnoreCase(type.trim())) {
            sensorType = SensorType.parse(type);
            if (sensorType == null) throw ApiException.badRequest("type phải là all | temperature | humidity | light");
        }
        String sb = searchBy == null ? null : searchBy.trim().toLowerCase(Locale.ROOT);
        String so = sort == null ? "newest" : sort.trim().toLowerCase(Locale.ROOT);
        return new SensorQueryService.DataFilter(TimeRange.resolve(timeRange, from, to, props.zone()), st, search, sb, sensorType, so);
    }
}
