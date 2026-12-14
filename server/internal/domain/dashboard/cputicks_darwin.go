//go:build darwin

package dashboard

/*
#include <mach/mach.h>
#include <mach/processor_info.h>
#include <mach/mach_host.h>
#include <stdlib.h>

static int read_darwin_cpu_ticks(unsigned long long **out_busy, unsigned long long **out_total, int *out_count) {
    natural_t numCPUs = 0;
    processor_info_array_t cpuInfo = NULL;
    mach_msg_type_number_t numCpuInfo = 0;

    kern_return_t kr = host_processor_info(
        mach_host_self(),
        PROCESSOR_CPU_LOAD_INFO,
        &numCPUs,
        &cpuInfo,
        &numCpuInfo
    );
    if (kr != KERN_SUCCESS || numCPUs == 0) {
        return -1;
    }

    unsigned long long *busy = (unsigned long long *)malloc(sizeof(unsigned long long) * numCPUs);
    unsigned long long *total = (unsigned long long *)malloc(sizeof(unsigned long long) * numCPUs);
    if (!busy || !total) {
        free(busy);
        free(total);
        vm_deallocate(mach_task_self(), (vm_address_t)cpuInfo, numCpuInfo * sizeof(integer_t));
        return -1;
    }

    for (natural_t i = 0; i < numCPUs; i++) {
        unsigned long long u = (unsigned long long)(unsigned int)cpuInfo[CPU_STATE_MAX * i + CPU_STATE_USER];
        unsigned long long s = (unsigned long long)(unsigned int)cpuInfo[CPU_STATE_MAX * i + CPU_STATE_SYSTEM];
        unsigned long long n = (unsigned long long)(unsigned int)cpuInfo[CPU_STATE_MAX * i + CPU_STATE_NICE];
        unsigned long long id = (unsigned long long)(unsigned int)cpuInfo[CPU_STATE_MAX * i + CPU_STATE_IDLE];
        busy[i] = u + s + n;
        total[i] = u + s + n + id;
    }

    vm_deallocate(mach_task_self(), (vm_address_t)cpuInfo, numCpuInfo * sizeof(integer_t));
    *out_busy = busy;
    *out_total = total;
    *out_count = (int)numCPUs;
    return 0;
}
*/
import "C"
import "unsafe"

func readCPUTicks() []cpuTick {
	var busyPtr, totalPtr *C.ulonglong
	var count C.int
	if C.read_darwin_cpu_ticks(&busyPtr, &totalPtr, &count) != 0 || count <= 0 {
		return nil
	}
	defer C.free(unsafe.Pointer(busyPtr))
	defer C.free(unsafe.Pointer(totalPtr))

	n := int(count)
	busySlice := unsafe.Slice(busyPtr, n)
	totalSlice := unsafe.Slice(totalPtr, n)
	res := make([]cpuTick, n)
	for i := 0; i < n; i++ {
		res[i] = cpuTick{
			busy:  float64(busySlice[i]),
			total: float64(totalSlice[i]),
		}
	}
	return res
}
