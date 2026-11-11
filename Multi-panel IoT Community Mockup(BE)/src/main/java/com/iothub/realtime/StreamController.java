package com.iothub.realtime;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import io.swagger.v3.oas.annotations.tags.Tag;
import com.iothub.config.OpenApiConfig;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * GET /api/stream?token=&lt;jwt&gt; - mo kenh SSE. Vi du phia Frontend:
 * <pre>
 * const es = new EventSource(`http://localhost:3000/api/stream?token=${token}`)
 * es.addEventListener('sensor_data', e => console.log(JSON.parse(e.data)))
 * </pre>
 */
@Tag(name = OpenApiConfig.TAG_SYSTEM)
@RestController
public class StreamController {

    private final SseHub hub;

    public StreamController(SseHub hub) {
        this.hub = hub;
    }

    @Operation(summary = "Kênh Server-Sent Events", description = "Mở bằng EventSource: /api/stream?token=JWT (EventSource không gửi được header). Sự kiện: connected, sensor_data, device_state, device_action, mqtt_status; comment ping mỗi 20 giây. Swagger UI không hiển thị được luồng sự kiện liên tục, nên thử bằng trình duyệt hoặc curl.")
    @GetMapping(path = "/api/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream() {
        return hub.subscribe();
    }
}
